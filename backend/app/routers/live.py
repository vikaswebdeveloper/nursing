"""GET /events: Server-Sent Events carrying topic names only (pages refetch through the normal endpoints)."""
import asyncio
import json
import time

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from .. import live
from ..deps import _load, bearer

router = APIRouter(tags=["live"])
HEARTBEAT_SECONDS = 15
MAX_STREAM_SECONDS = 30 * 60


@router.get("/events")
async def events(request: Request):
    token = bearer(request)
    user = await asyncio.to_thread(_load, token) if token else None
    if not user:
        from fastapi import HTTPException

        raise HTTPException(401, "Not signed in")
    queue = live.subscribe(asyncio.get_running_loop())

    async def stream():
        started = time.monotonic()
        yield "event: ready\ndata: {}\n\n"
        try:
            while True:
                if await request.is_disconnected():
                    return
                if time.monotonic() - started > MAX_STREAM_SECONDS:
                    yield "event: bye\ndata: {}\n\n"
                    return
                try:
                    topics = await asyncio.wait_for(queue.get(), timeout=HEARTBEAT_SECONDS)
                except asyncio.TimeoutError:
                    if not await asyncio.to_thread(_load, token):  # the login is checked every 15 s
                        yield "event: ended\ndata: {}\n\n"
                        return
                    yield ": keep-alive\n\n"
                    continue
                if topics == ["*bye"]:
                    yield "event: bye\ndata: {}\n\n"
                    return
                yield f"data: {json.dumps(topics)}\n\n"
        finally:
            live.unsubscribe(queue)

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
