from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.schemas import EvalTokenRequest, LoginRequest, SignupRequest, UserSummary
from app.config import get_settings
from app.core.errors import AuthenticationError, ConflictError
from app.core.security import (
    generate_bearer_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.models.user import AuthToken, User, UserProfile


def normalize_allergens(allergens: list[str]) -> list[str]:
    """Normalize allergen strings to unique, lowercase, trimmed tokens."""
    seen: set[str] = set()
    normalized: list[str] = []
    for item in allergens:
        token = item.strip().lower()
        if token and token not in seen:
            seen.add(token)
            normalized.append(token)
    return normalized


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def build_user_summary(user: User) -> UserSummary:
    profile = user.profile
    return UserSummary(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        is_eval_user=user.is_eval_user,
        diet=profile.diet,  # type: ignore[arg-type]
        allergens=list(profile.allergens),
        city=profile.city,
        budget_inr=profile.budget_inr,
        default_address=profile.default_address,
    )


def issue_token(session: Session, user: User) -> str:
    """Create and persist a hashed bearer token for the given user."""
    settings = get_settings()
    raw_token = generate_bearer_token()
    expires_at = datetime.now(UTC) + timedelta(hours=settings.token_ttl_hours)
    session.add(
        AuthToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=expires_at,
            revoked=False,
        )
    )
    session.flush()
    return raw_token


def signup_user(session: Session, payload: SignupRequest) -> tuple[User, str]:
    normalized_email = payload.email.strip().lower()
    if "@" not in normalized_email:
        raise AuthenticationError("Invalid email address.", error_code="INVALID_EMAIL")

    existing = session.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise ConflictError("An account with this email already exists.", error_code="EMAIL_EXISTS")

    user = User(
        id=f"usr_{uuid4().hex[:16]}",
        email=normalized_email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_eval_user=False,
    )
    profile = UserProfile(
        user_id=user.id,
        diet=payload.diet,
        allergens=normalize_allergens(payload.allergens),
        city=payload.city.strip(),
        budget_inr=payload.budget_inr,
        default_address=payload.default_address,
    )
    user.profile = profile
    session.add(user)
    session.flush()

    token = issue_token(session, user)
    session.commit()
    session.refresh(user)
    return user, token


def login_user(session: Session, payload: LoginRequest) -> tuple[User, str]:
    normalized_email = payload.email.strip().lower()
    user = session.scalar(select(User).where(User.email == normalized_email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise AuthenticationError("Invalid email or password.", error_code="INVALID_CREDENTIALS")

    token = issue_token(session, user)
    session.commit()
    session.refresh(user)
    return user, token


def create_eval_user_and_token(session: Session, payload: EvalTokenRequest) -> tuple[User, str]:
    """Create a fresh isolated evaluation user and return its bearer token."""
    suffix = uuid4().hex[:16]
    user = User(
        id=f"eval_{suffix}",
        email=f"eval_{suffix}@eval.twiggygenie.local",
        full_name=f"Eval User ({payload.diet})",
        password_hash=None,
        is_eval_user=True,
    )
    profile = UserProfile(
        user_id=user.id,
        diet=payload.diet,
        allergens=normalize_allergens(payload.allergens),
        city=payload.city.strip(),
        budget_inr=payload.budget,
        default_address=f"{payload.city.strip()} Test Address",
    )
    user.profile = profile
    session.add(user)
    session.flush()

    token = issue_token(session, user)
    session.commit()
    session.refresh(user)
    return user, token


def authenticate_bearer_token(session: Session, raw_token: str) -> User:
    """Resolve and validate an active bearer token to its owning user."""
    if not raw_token:
        raise AuthenticationError("Missing bearer token.")

    hashed = hash_token(raw_token)
    auth_token = session.scalar(select(AuthToken).where(AuthToken.token_hash == hashed))
    if auth_token is None or auth_token.revoked:
        raise AuthenticationError("Invalid or revoked bearer token.")

    if _ensure_utc(auth_token.expires_at) <= datetime.now(UTC):
        raise AuthenticationError("Bearer token has expired.")

    user = session.get(User, auth_token.user_id)
    if user is None or user.profile is None:
        raise AuthenticationError("Token owner not found.")
    return user


def revoke_token(session: Session, raw_token: str) -> None:
    hashed = hash_token(raw_token)
    auth_token = session.scalar(select(AuthToken).where(AuthToken.token_hash == hashed))
    if auth_token is not None:
        auth_token.revoked = True
        session.commit()
