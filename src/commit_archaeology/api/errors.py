"""Typed API errors matching API_SPEC.md taxonomy."""

from __future__ import annotations

from fastapi import Request
from fastapi.responses import JSONResponse


class ApiError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        hint: str,
        headers: dict[str, str] | None = None,
        extra: dict[str, object] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.hint = hint
        self.headers = headers or {}
        self.extra = extra or {}


def get_request_id(request: Request) -> str:
    return str(getattr(request.state, "request_id", "unknown"))


async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    rid = get_request_id(request)
    body: dict[str, object] = {
        "code": exc.code,
        "message": exc.message,
        "request_id": rid,
        "hint": exc.hint,
    }
    body.update(exc.extra)
    headers = dict(exc.headers)
    headers["X-Request-ID"] = rid
    return JSONResponse(status_code=exc.status_code, content=body, headers=headers)
