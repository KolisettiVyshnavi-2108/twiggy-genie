from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user
from app.core.db import get_db
from app.genie.service import GenieChatRequest, stream_genie_chat
from app.models.user import User

router = APIRouter(prefix="/api/genie", tags=["genie"])


@router.post("/chat")
async def chat_with_genie(
    payload: GenieChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Stream Genie AI responses and live tool-call traces over Server-Sent Events."""
    return StreamingResponse(
        stream_genie_chat(db, current_user, payload),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
