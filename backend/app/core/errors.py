from fastapi import status


class TwiggyError(Exception):
    """Base domain error for Twiggy Genie."""

    status_code: int = status.HTTP_400_BAD_REQUEST
    error_code: str = "TWIGGY_ERROR"

    def __init__(self, message: str, *, error_code: str | None = None, details: dict | None = None):
        super().__init__(message)
        self.message = message
        if error_code:
            self.error_code = error_code
        self.details = details or {}


class AuthenticationError(TwiggyError):
    status_code = status.HTTP_401_UNAUTHORIZED
    error_code = "UNAUTHORIZED"


class ForbiddenError(TwiggyError):
    status_code = status.HTTP_403_FORBIDDEN
    error_code = "FORBIDDEN"


class NotFoundError(TwiggyError):
    status_code = status.HTTP_404_NOT_FOUND
    error_code = "NOT_FOUND"


class ConflictError(TwiggyError):
    status_code = status.HTTP_409_CONFLICT
    error_code = "CONFLICT"


class GuardrailViolationError(TwiggyError):
    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    error_code = "GUARDRAIL_VIOLATION"
