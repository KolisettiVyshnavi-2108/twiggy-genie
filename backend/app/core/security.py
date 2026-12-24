import hashlib
import hmac
import secrets

_SCRYPT_N = 16384
_SCRYPT_R = 8
_SCRYPT_P = 1


def generate_bearer_token() -> str:
    """Generate a cryptographically secure bearer token."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Hash a bearer token with SHA-256 before storing in the database."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_confirmation_id() -> str:
    """Generate a backend-owned order confirmation identifier."""
    return f"cfm_{secrets.token_urlsafe(18)}"


def hash_password(password: str) -> str:
    """Hash a password with stdlib scrypt and a random 16-byte salt."""
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
    )
    return f"scrypt${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: str | None) -> bool:
    """Verify a password against a stored scrypt hash in constant time."""
    if not stored_hash or not stored_hash.startswith("scrypt$"):
        return False
    parts = stored_hash.split("$")
    if len(parts) != 3:
        return False
    _, salt_hex, hash_hex = parts
    try:
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except ValueError:
        return False
    actual = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
    )
    return hmac.compare_digest(actual, expected)
