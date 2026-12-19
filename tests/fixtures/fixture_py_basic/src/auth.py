"""Authentication helpers."""


class AuthService:
    """Validates user tokens statically."""

    def verify_token(self, token: str) -> bool:
        """Check whether token has expected prefix."""
        return token.startswith("tok_")


def hash_secret(secret: str) -> str:
    """Deterministic stub hash."""
    return f"hash:{secret}"
