from fastapi import Depends, Header
from sqlalchemy.orm import Session

from app.auth.service import authenticate_bearer_token
from app.core.db import get_db
from app.core.errors import AuthenticationError
from app.models.user import User


def extract_bearer_token(authorization: str | None = Header(default=None)) -> str:
    """Extract raw bearer token from the Authorization header."""
    if not authorization:
        raise AuthenticationError("Authorization header is required.")
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise AuthenticationError("Authorization header must use Bearer scheme.")
    return parts[1].strip()


def get_current_user(
    token: str = Depends(extract_bearer_token),
    db: Session = Depends(get_db),
) -> User:
    """FastAPI dependency returning the authenticated user."""
    return authenticate_bearer_token(db, token)
