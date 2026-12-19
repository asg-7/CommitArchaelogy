"""Tests for AuthService."""
from src.auth import AuthService, hash_secret


def test_verify_token_accepts_prefix() -> None:
    svc = AuthService()
    assert svc.verify_token("tok_123") is True


def test_hash_secret() -> None:
    assert hash_secret("abc") == "hash:abc"
