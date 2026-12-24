import json
import logging
from collections.abc import AsyncGenerator
from typing import Any

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import get_settings
from app.core.errors import TwiggyError
from app.genie.gate import is_explicit_high_value_approval, is_explicit_order_confirmation
from app.genie.prompts import build_genie_system_prompt
from app.genie.tools import build_gemini_tools
from app.mcp_server.executor import execute_tool_for_user
from app.models.user import User

logger = logging.getLogger(__name__)

_MAX_TOOL_ROUNDS = 8


class ChatMessage(BaseModel):
    role: str = Field(..., pattern="^(user|assistant|model)$")
    content: str


class GenieChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    history: list[ChatMessage] = Field(default_factory=list)


def _format_sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _is_gemini_configured(api_key: str) -> bool:
    key = (api_key or "").strip()
    return bool(key) and not key.startswith("replace-with-")


def _build_contents(history: list[ChatMessage], latest_message: str) -> list[types.Content]:
    contents: list[types.Content] = []
    for item in history[-12:]:
        role = "model" if item.role in {"assistant", "model"} else "user"
        contents.append(types.Content(role=role, parts=[types.Part.from_text(text=item.content)]))
    contents.append(types.Content(role="user", parts=[types.Part.from_text(text=latest_message)]))
    return contents


async def stream_genie_chat(
    session: Session,
    user: User,
    request: GenieChatRequest,
) -> AsyncGenerator[str, None]:
    """Run Gemini tool-calling loop over the shared commerce tools and yield SSE events."""
    settings = get_settings()
    if not _is_gemini_configured(settings.gemini_api_key):
        yield _format_sse(
            "error",
            {
                "error": "GEMINI_API_KEY_MISSING",
                "message": "GEMINI_API_KEY is not configured in .env. Set a valid key to use Genie chat.",
            },
        )
        yield _format_sse("done", {"tool_trace": [], "confirmation_id": None})
        return

    client = genai.Client(api_key=settings.gemini_api_key)
    tools = build_gemini_tools()
    config = types.GenerateContentConfig(
        system_instruction=build_genie_system_prompt(user.profile),
        tools=tools,
        temperature=0.2,
    )
    contents = _build_contents(request.history, request.message)
    tool_trace: list[dict[str, Any]] = []
    latest_confirmation_id: str | None = None

    try:
        for _round in range(_MAX_TOOL_ROUNDS):
            response = client.models.generate_content(
                model=settings.gemini_model,
                contents=contents,
                config=config,
            )

            function_calls = list(response.function_calls or [])
            if not function_calls:
                text = (response.text or "").strip()
                if text:
                    yield _format_sse("message", {"text": text})
                yield _format_sse(
                    "done",
                    {"tool_trace": tool_trace, "confirmation_id": latest_confirmation_id},
                )
                return

            if response.candidates and response.candidates[0].content:
                contents.append(response.candidates[0].content)

            response_parts: list[types.Part] = []
            for call in function_calls:
                tool_name = call.name or ""
                arguments = dict(call.args or {})
                yield _format_sse("tool_call", {"name": tool_name, "arguments": arguments})

                # Hard backend confirmation gate inside Genie agent
                if tool_name == "place_order" and not is_explicit_order_confirmation(request.message):
                    tool_payload = {
                        "ok": False,
                        "tool": tool_name,
                        "error": "CONFIRMATION_GATE_BLOCKED",
                        "message": (
                            "User did not explicitly confirm order placement in this message. "
                            "Ask the user for explicit approval before calling place_order."
                        ),
                    }
                else:
                    if (
                        tool_name == "place_order"
                        and arguments.get("confirm_high_value")
                        and not is_explicit_high_value_approval(request.message)
                    ):
                        arguments["confirm_high_value"] = False
                    try:
                        data = execute_tool_for_user(session, user, tool_name, arguments)
                        tool_payload = {"ok": True, "tool": tool_name, "data": data}
                        if tool_name == "preview_order":
                            latest_confirmation_id = data.get("confirmation_id")
                            yield _format_sse("preview", data)
                        elif tool_name == "place_order":
                            yield _format_sse("order", data)
                    except TwiggyError as exc:
                        session.rollback()
                        tool_payload = {
                            "ok": False,
                            "tool": tool_name,
                            "error": exc.error_code,
                            "message": exc.message,
                            "details": exc.details,
                        }

                trace_entry = {
                    "name": tool_name,
                    "arguments": arguments,
                    "ok": bool(tool_payload.get("ok")),
                    "error": tool_payload.get("error"),
                }
                tool_trace.append(trace_entry)
                yield _format_sse("tool_result", tool_payload)
                response_parts.append(
                    types.Part.from_function_response(name=tool_name, response=tool_payload)
                )

            contents.append(types.Content(role="user", parts=response_parts))

        yield _format_sse(
            "message",
            {
                "text": (
                    "I reached the maximum number of tool steps for this turn. "
                    "Please let me know how you'd like to proceed."
                )
            },
        )
        yield _format_sse(
            "done",
            {"tool_trace": tool_trace, "confirmation_id": latest_confirmation_id},
        )
    except genai_errors.APIError as exc:
        logger.warning("Gemini API error: %s", exc)
        yield _format_sse(
            "error",
            {"error": "GEMINI_API_ERROR", "message": f"Gemini API error: {exc.message}"},
        )
        yield _format_sse(
            "done",
            {"tool_trace": tool_trace, "confirmation_id": latest_confirmation_id},
        )
