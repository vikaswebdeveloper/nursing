"""AI providers: Groq (free tier, model chain with per-key limits), Claude (paid), and demo (no calls).

Agents run a tool-calling loop (`run_agent`); structured answers come from `structured`.
"""
import hashlib
import json
import logging
import re
import time
from dataclasses import dataclass
from typing import Any, Callable

from .. import usage
from ..config import settings

log = logging.getLogger(__name__)

_FALLBACK_MODELS = ("claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5")
FALLBACK_BETA = "server-side-fallback-2026-07-01"
GROQ_MAX_TOOL_RESULT_CHARS = 3_000   # free tier: about 8k tokens per minute, so keep every request small
GROQ_HISTORY_BUDGET_CHARS = 10_000
GROQ_MAX_COMPLETION_TOKENS = 2_048
GROQ_MAX_BAD_TOOL_CALLS = 3
SHORT_WAIT_SECONDS = 90
MAX_LIMIT_HITS = 6
_TOO_LARGE = re.compile(r"Limit\s+(\d+),\s*Requested\s+(\d+)", re.IGNORECASE)
_WAIT = re.compile(r"try again in\s+(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:([\d.]+)s)?", re.IGNORECASE)


class LLMError(Exception):
    pass


class AllModelsBusy(LLMError):
    pass


class BadKey(LLMError):
    pass


class RequestTooLarge(LLMError):
    pass


@dataclass
class Tool:
    name: str
    description: str
    parameters: dict
    fn: Callable[..., str]

    def openai(self) -> dict:
        return {"type": "function", "function": {"name": self.name, "description": self.description,
                                                  "parameters": self.parameters}}

    def claude(self) -> dict:
        return {"name": self.name, "description": self.description, "input_schema": self.parameters}


def obj(props: dict, required: list[str] | None = None) -> dict:
    return {"type": "object", "properties": props, "required": required or list(props)}


# ---- Groq rate-limit bookkeeping, kept per key (limits are metered per key/account) ----
_resting: dict[str, dict[str, float]] = {}
_input_limit: dict[str, dict[str, int]] = {}
_chars_per_token = 3.5


def _key_id(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()[:10]


def _rest(key: str) -> dict[str, float]:
    return _resting.setdefault(_key_id(key), {})


def _limits(key: str) -> dict[str, int]:
    return _input_limit.setdefault(_key_id(key), {})


def _wait_seconds(message: str) -> float:
    m = _WAIT.search(message or "")
    if not m or not any(m.groups()):
        return 60.0
    h, mi, s = (float(x) if x else 0.0 for x in m.groups())
    return h * 3600 + mi * 60 + s


def _groq(key: str):
    from groq import Groq

    return Groq(api_key=key, max_retries=0)


def _claude():
    import anthropic

    return anthropic.Anthropic(api_key=settings.anthropic_api_key)


def claude_available() -> bool:
    return bool(settings.anthropic_api_key)


# ---------------------------------------------------------------- Groq
def _trim_history(messages: list[dict]) -> list[dict]:
    """Keep the conversation inside the token budget: older tool results become short stubs."""
    total = sum(len(str(m.get("content") or "")) for m in messages)
    if total <= GROQ_HISTORY_BUDGET_CHARS:
        return messages
    out = [dict(m) for m in messages]
    for m in out[1:-2]:
        if total <= GROQ_HISTORY_BUDGET_CHARS:
            break
        if m.get("role") == "tool" and len(m["content"]) > 300:
            total -= len(m["content"]) - 300
            m["content"] = m["content"][:300] + "... (shortened)"
    return out


def _shorten(messages: list[dict], limit_tokens: int) -> bool:
    """Shorten for a model's input limit: every tool result but the newest becomes a stub, then long messages are cut."""
    budget = int(limit_tokens * 0.85 * _chars_per_token)
    changed = False
    tools = [m for m in messages if m.get("role") == "tool"]
    for m in tools[:-1]:
        if len(m["content"]) > 300:
            m["content"] = m["content"][:300] + "... (shortened to fit the model's limit)"
            changed = True
    while sum(len(str(m.get("content") or "")) for m in messages) > budget:
        longest = max(messages[1:], key=lambda m: len(str(m.get("content") or "")), default=None)
        if not longest or len(str(longest.get("content") or "")) <= 400:
            break
        c = str(longest["content"])
        longest["content"] = c[: max(400, len(c) // 2)] + "... (shortened to fit the model's limit)"
        changed = True
    return changed


def groq_call(agent: str, messages: list[dict], tools: list[dict] | None, log_fn: Callable[[str], None],
              can_shorten: bool = True, json_mode: bool = False):
    """One Groq chat completion. Uses the agent's own key; if that key is rejected or out of quota, the default
    GROQ_API_KEY takes over. Raises AllModelsBusy / RequestTooLarge / BadKey."""
    keys = list(dict.fromkeys(k for k in (settings.groq_key_for(agent), settings.groq_api_key) if k))
    if not keys:
        raise BadKey("No Groq key is set for this agent and there is no default GROQ_API_KEY.")
    for i, key in enumerate(keys):
        try:
            return _groq_call(key, agent, messages, tools, log_fn, can_shorten, json_mode)
        except (BadKey, AllModelsBusy) as e:
            if i == len(keys) - 1:
                raise
            log_fn(f"{'the agent key was rejected' if isinstance(e, BadKey) else 'the agent key is at its limit'}; trying the default key")


def _groq_call(key: str, agent: str, messages: list[dict], tools: list[dict] | None, log_fn: Callable[[str], None],
               can_shorten: bool = True, json_mode: bool = False):
    import groq as groq_mod

    global _chars_per_token
    chain = settings.groq_model_chain()
    refused: set[str] = set()
    shortened = False
    limit_hits = 0
    while True:
        now = time.time()
        usable = [m for m in chain if _rest(key).get(m, 0) <= now and m not in refused]
        if not usable:
            soonest = min((_rest(key).get(m, 0) - now for m in chain), default=0)
            if 0 < soonest <= SHORT_WAIT_SECONDS and not refused:
                time.sleep(soonest + 1)
                continue
            if refused:
                raise RequestTooLarge("This request is bigger than every Groq model's per-minute input limit.")
            raise AllModelsBusy(f"Every Groq model is at its usage limit, first free again in {int(max(soonest, 0) // 60)}m.")
        model = usable[0]
        limit = _limits(key).get(model)
        est = sum(len(str(m.get("content") or "")) for m in messages) / _chars_per_token
        if limit and est > limit:
            refused.add(model)
            if len(usable) > 1:
                log_fn(f"{model} can't take a request this big ({int(est)} > {limit} tokens per minute), continuing on the next model")
            continue
        kwargs: dict[str, Any] = dict(model=model, messages=messages, max_completion_tokens=GROQ_MAX_COMPLETION_TOKENS)
        if tools:
            kwargs.update(tools=tools, tool_choice="auto")
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        try:
            resp = _groq(key).chat.completions.create(**kwargs)
        except groq_mod.RateLimitError as e:
            msg = str(e)
            m = _TOO_LARGE.search(msg)
            if m or e.status_code == 413:
                lim, req = (int(m.group(1)), int(m.group(2))) if m else (6000, int(est))
                _limits(key)[model] = lim
                chars = sum(len(str(x.get("content") or "")) for x in messages)
                if req:
                    _chars_per_token = min(6.0, max(1.5, chars / req))
                refused.add(model)
                if [x for x in chain if x not in refused and _rest(key).get(x, 0) <= time.time()]:
                    continue
                if can_shorten and _shorten(messages, max(_limits(key).values())):
                    log_fn(f"request shortened to fit the {max(_limits(key).values())}-token limit")
                    refused.clear()
                    shortened = True
                    continue
                raise RequestTooLarge("This request is bigger than every Groq model's per-minute input limit.")
            wait = _wait_seconds(msg)
            _rest(key)[model] = time.time() + wait
            limit_hits += 1
            if wait <= SHORT_WAIT_SECONDS and limit_hits < MAX_LIMIT_HITS:
                log_fn(f"The per-minute limit was reached; waiting about {int(wait) + 1}s")
                continue
            log_fn(f"{model} is at its usage limit")
            # never retry forever: hand over to Claude (or the default key), or fail the scan clearly
            raise AllModelsBusy(f"Groq keeps refusing requests: {model} is at its usage limit, first free again in about {int(_wait_seconds(msg) // 60) + 1} min.")
        except groq_mod.APIStatusError as e:
            if e.status_code == 413:
                _limits(key)[model] = max(1000, int(est * 0.8))
                refused.add(model)
                continue
            if e.status_code in (401, 403):
                raise BadKey(f"Groq rejected the API key ({e.status_code}).")
            if e.status_code in (404, 400) and "decommission" in str(e).lower():
                chain = [c for c in chain if c != model]
                if not chain:
                    raise LLMError("The configured Groq model is no longer available.")
                continue
            raise LLMError(f"Groq error: {e}")
        except groq_mod.APIError as e:
            raise LLMError(f"Groq error: {e}")
        u = getattr(resp, "usage", None)
        usage.record("groq", model, getattr(u, "prompt_tokens", 0), getattr(u, "completion_tokens", 0), agent)
        _ = shortened
        return resp


def _groq_agent(agent: str, system: str, user: str, tools: list[Tool], max_steps: int, log_fn) -> str:
    by_name = {t.name: t for t in tools}
    schemas = [t.openai() for t in tools]
    messages: list[dict] = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    bad = 0
    for step in range(max_steps):
        try:
            resp = groq_call(agent, _trim_history(messages), schemas, log_fn)
        except Exception as e:
            if "tool_use_failed" in str(e) or "output_parse_failed" in str(e):
                bad += 1
                if bad > GROQ_MAX_BAD_TOOL_CALLS:
                    raise LLMError("output_parse_failed")
                continue
            raise
        msg = resp.choices[0].message
        calls = msg.tool_calls or []
        if not calls:
            return msg.content or ""
        messages.append({"role": "assistant", "content": msg.content or "",
                         "tool_calls": [{"id": c.id, "type": "function",
                                         "function": {"name": c.function.name, "arguments": c.function.arguments}}
                                        for c in calls]})
        for c in calls:
            messages.append({"role": "tool", "tool_call_id": c.id, "content": _run_tool(by_name, c.function.name, c.function.arguments)})
    log_fn(f"used all {max_steps} steps and wrote its report from what it had read")
    messages.append({"role": "user", "content": "You are out of steps. Give your final answer from what you've read."})
    resp = groq_call(agent, _trim_history(messages), None, log_fn)
    return resp.choices[0].message.content or ""


def _run_tool(by_name: dict[str, Tool], name: str, raw_args) -> str:
    tool = by_name.get(name)
    if not tool:
        return f"Error: unknown tool {name}"
    try:
        args = raw_args if isinstance(raw_args, dict) else json.loads(raw_args or "{}")
        out = str(tool.fn(**args))
    except TypeError as e:
        out = f"Error: bad arguments ({e})"
    except Exception as e:  # a failing tool must not end the agent
        out = f"Error: {e}"
    return out[:GROQ_MAX_TOOL_RESULT_CHARS]


# ---------------------------------------------------------------- Claude
def _claude_create(**kwargs):
    c = _claude()
    extra = {"thinking": {"type": "adaptive"}, "output_config": {"effort": settings.agent_effort}}
    last: Exception | None = None
    for model in dict.fromkeys([settings.claude_model, *_FALLBACK_MODELS]):
        for with_extra in (True, False):
            try:
                resp = c.messages.create(model=model, **kwargs, **({"extra_body": extra} if with_extra else {}))
            except Exception as e:
                last = e
                code = getattr(e, "status_code", None)
                if code == 404:
                    break  # unknown model: try the next
                if code == 400 and with_extra:
                    continue  # the options may be unsupported: retry plain
                raise LLMError(f"Claude error: {e}")
            u = resp.usage
            usage.record("anthropic", model, (u.input_tokens or 0) + (getattr(u, "cache_read_input_tokens", 0) or 0)
                         + (getattr(u, "cache_creation_input_tokens", 0) or 0), u.output_tokens or 0)
            return resp
    raise LLMError(f"Claude error: {last}")


def _claude_agent(agent: str, system: str, user: str, tools: list[Tool], max_steps: int, log_fn) -> str:
    by_name = {t.name: t for t in tools}
    schemas = [t.claude() for t in tools]
    messages: list[dict] = [{"role": "user", "content": user}]
    for _ in range(max_steps):
        resp = _claude_create(max_tokens=8000, system=system, tools=schemas, messages=messages)
        uses = [b for b in resp.content if b.type == "tool_use"]
        if not uses:
            return "".join(b.text for b in resp.content if b.type == "text")
        messages.append({"role": "assistant", "content": resp.content})
        messages.append({"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": b.id, "content": _run_tool(by_name, b.name, b.input)} for b in uses]})
    log_fn(f"used all {max_steps} steps and wrote its report from what it had read")
    messages.append({"role": "user", "content": "You are out of steps. Give your final answer from what you've read."})
    resp = _claude_create(max_tokens=4000, system=system, messages=messages)
    return "".join(b.text for b in resp.content if b.type == "text")


# ---------------------------------------------------------------- public API
def run_agent(agent: str, system: str, user: str, tools: list[Tool], log_fn: Callable[[str], None] = lambda s: None) -> str:
    """Run a tool-using agent to its final text. Groq first (with Claude as the last resort), or Claude directly."""
    usage.note(agent=agent)
    provider = settings.provider
    if provider == "groq":
        try:
            return _groq_agent(agent, system, user, tools, settings.groq_max_iterations, log_fn)
        except (AllModelsBusy, RequestTooLarge) as e:
            if not claude_available():
                raise LLMError(str(e) + " Add ANTHROPIC_API_KEY or upgrade Groq.")
            log_fn(f"{e} Continuing on Claude.")
            return _claude_agent(agent, system, user, tools, settings.agent_max_iterations, log_fn)
    if provider == "anthropic":
        return _claude_agent(agent, system, user, tools, settings.agent_max_iterations, log_fn)
    raise LLMError("No AI provider is configured (demo mode).")


def structured(agent: str, system: str, user: str, schema: dict, log_fn: Callable[[str], None] = lambda s: None) -> dict:
    """One call that returns a JSON object matching `schema`. Never shortened (that would drop facts)."""
    usage.note(agent=agent)

    def via_claude() -> dict:
        tool = {"name": "answer", "description": "Give the answer.", "input_schema": schema}
        resp = _claude_create(max_tokens=8000, system=system, tools=[tool], tool_choice={"type": "tool", "name": "answer"},
                              messages=[{"role": "user", "content": user}])
        for b in resp.content:
            if b.type == "tool_use":
                return dict(b.input)
        raise LLMError("The AI did not return a structured answer.")

    if settings.provider == "anthropic":
        return via_claude()
    if settings.provider == "groq":
        prompt = (f"{user}\n\nReply with ONLY a JSON object matching this JSON schema:\n{json.dumps(schema)}")
        try:
            resp = groq_call(agent, [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
                             None, log_fn, can_shorten=False, json_mode=True)
            return json.loads(resp.choices[0].message.content or "{}")
        except (AllModelsBusy, RequestTooLarge) as e:
            if not claude_available():
                raise LLMError(str(e) + " Add ANTHROPIC_API_KEY or upgrade Groq.")
            log_fn(f"{e} Continuing on Claude.")
            return via_claude()
        except ValueError:
            raise LLMError("The AI answered with invalid JSON.")
    raise LLMError("No AI provider is configured (demo mode).")
