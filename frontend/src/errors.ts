// Turn a raw backend/provider error (e.g. "APIStatusError: Error code: 413 - {'error': …}") into a short,
// human-readable summary and a next step. The raw text is kept separately so admins can still see the detail,
// but normal users only ever see the friendly summary - it never names the AI provider, model or account.
export interface FriendlyError {
  summary: string
  hint?: string
}

export function friendlyScanError(raw: string | null | undefined): FriendlyError {
  const t = (raw || '').toLowerCase()
  const has = (...needles: string[]) => needles.some((n) => t.includes(n))

  if (has('rate_limit', 'rate limit', 'request too large', 'too large for model', 'tokens per minute', 'tpm', 'itpm') || /\b429\b/.test(t) || /\b413\b/.test(t))
    return {
      summary: 'The AI engine is rate-limited right now - the scan asked for more tokens per minute than the current plan allows.',
      hint: 'Wait a minute and run the scan again. Very large repositories may need a higher AI plan or the Claude engine.',
    }
  if (has('invalid api key', 'incorrect api key', 'authentication', 'unauthorized', 'no api key', 'api key') || /\b401\b/.test(t))
    return { summary: 'The AI engine rejected the API key.', hint: 'Check the API key in the project settings and try again.' }
  if (has('quota', 'insufficient', 'billing', 'payment', 'credit', 'out of') || /\b402\b/.test(t))
    return { summary: 'The AI engine account has run out of quota or credit.', hint: 'Top up the AI account, or switch engines in settings.' }
  if (has('timeout', 'timed out', 'connection', 'econn', 'network', 'dns', 'getaddrinfo'))
    return { summary: 'The scan could not reach the AI engine.', hint: 'Check the connection and run the scan again.' }
  if (has('overloaded', 'temporarily unavailable', 'service unavailable', 'bad gateway') || /\b50[234]\b/.test(t))
    return { summary: 'The AI engine is temporarily unavailable.', hint: 'Give it a moment and run the scan again.' }
  if (has('content filter', 'content_filter', 'moderation', 'safety'))
    return { summary: 'The AI engine refused part of this content.', hint: 'This can happen on unusual files; try scanning again.' }
  if (has('output_parse_failed', 'parsing failed', 'parse', 'invalid json', "couldn't return valid json", 'failed_generation'))
    return {
      summary: 'The AI engine returned output the app couldn’t read - the free-tier model didn’t produce valid JSON.',
      hint: 'Just run the scan again; the engine retries other models. For fewer of these, switch to the Claude engine in settings.',
    }

  return { summary: 'The scan could not finish because of an unexpected error.', hint: 'Try running it again. If it keeps failing, check the activity log below.' }
}
