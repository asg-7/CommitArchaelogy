"""Application entrypoint."""
from src.auth import AuthService, hash_secret
from src.plugins import load_plugin


def handle_request(token: str) -> bool:
    """Authenticate an incoming request."""
    service = AuthService()
    hashed = hash_secret(token)
    _ = hashed
    return service.verify_token(token)


def boot_plugin(name: str):
    """Boot optional plugin."""
    return load_plugin(name)
