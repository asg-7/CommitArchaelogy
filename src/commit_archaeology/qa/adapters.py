"""Replaceable LLM provider adapters for Grounded Q&A."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol
from urllib.parse import quote

import httpx


def _post_json(url: str, *, headers: dict[str, str], payload: dict[str, Any], provider: str) -> dict[str, Any]:
    try:
        with httpx.Client(timeout=30.0, follow_redirects=False, trust_env=False) as client:
            resp = client.post(url, headers=headers, json=payload)
            if 300 <= resp.status_code < 400:
                raise RuntimeError(f"{provider} request failed: redirect rejected ({resp.status_code})")
            resp.raise_for_status()
            data = resp.json()
            if not isinstance(data, dict):
                raise RuntimeError(f"{provider} request failed: invalid response payload")
            return data
    except httpx.HTTPError as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        if status is not None:
            raise RuntimeError(f"{provider} request failed with status {status}") from None
        raise RuntimeError(f"{provider} request failed ({type(exc).__name__})") from None


@dataclass(frozen=True)
class AdapterResponse:
    text: str
    tokens_prompt: int
    tokens_completion: int
    provider: str


class LLMAdapter(Protocol):
    name: str

    def generate(self, system_prompt: str, user_prompt: str) -> AdapterResponse: ...


class NullAdapter:
    name = "none"

    def generate(self, system_prompt: str, user_prompt: str) -> AdapterResponse:
        raise RuntimeError("LLM provider disabled")


class RecordedReplayAdapter:
    """Deterministic adapter for contract tests and offline evaluation."""

    def __init__(self, name: str, response_text: str, prompt_tokens: int = 420, completion_tokens: int = 95) -> None:
        self.name = name
        self._response_text = response_text
        self._prompt_tokens = prompt_tokens
        self._completion_tokens = completion_tokens

    def generate(self, system_prompt: str, user_prompt: str) -> AdapterResponse:
        return AdapterResponse(
            text=self._response_text,
            tokens_prompt=self._prompt_tokens,
            tokens_completion=self._completion_tokens,
            provider=self.name,
        )


class OpenAIAdapter:
    name = "openai"

    def __init__(self, api_key: str, model: str = "gpt-4o-mini") -> None:
        self._api_key = api_key
        self._model = model

    def generate(self, system_prompt: str, user_prompt: str) -> AdapterResponse:
        data = _post_json(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {self._api_key}"},
            payload={
                "model": self._model,
                "temperature": 0.1,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            },
            provider=self.name,
        )
        text = str(data["choices"][0]["message"]["content"])
        usage = data.get("usage", {})
        return AdapterResponse(
            text=text,
            tokens_prompt=int(usage.get("prompt_tokens", 0)),
            tokens_completion=int(usage.get("completion_tokens", 0)),
            provider=self.name,
        )


class AnthropicAdapter:
    name = "anthropic"

    def __init__(self, api_key: str, model: str = "claude-3-5-sonnet-latest") -> None:
        self._api_key = api_key
        self._model = model

    def generate(self, system_prompt: str, user_prompt: str) -> AdapterResponse:
        data = _post_json(
            "https://api.anthropic.com/v1/messages",
            headers={
                "x-api-key": self._api_key,
                "anthropic-version": "2023-06-01",
            },
            payload={
                "model": self._model,
                "max_tokens": 900,
                "temperature": 0.1,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}],
            },
            provider=self.name,
        )
        blocks = data.get("content", [])
        text = "".join(str(b.get("text", "")) for b in blocks if b.get("type") == "text")
        usage = data.get("usage", {})
        return AdapterResponse(
            text=text,
            tokens_prompt=int(usage.get("input_tokens", 0)),
            tokens_completion=int(usage.get("output_tokens", 0)),
            provider=self.name,
        )


class GeminiAdapter:
    name = "gemini"

    def __init__(self, api_key: str, model: str = "gemini-2.5-flash") -> None:
        self._api_key = api_key
        self._model = model

    def generate(self, system_prompt: str, user_prompt: str) -> AdapterResponse:
        safe_model = quote(self._model, safe=".-_:")
        data = _post_json(
            f"https://generativelanguage.googleapis.com/v1beta/models/{safe_model}:generateContent",
            headers={"x-goog-api-key": self._api_key},
            payload={
                "systemInstruction": {"parts": [{"text": system_prompt}]},
                "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                "generationConfig": {"temperature": 0.1},
            },
            provider=self.name,
        )
        cands = data.get("candidates", [])
        parts = cands[0].get("content", {}).get("parts", []) if cands else []
        text = "".join(str(p.get("text", "")) for p in parts)
        usage = data.get("usageMetadata", {})
        return AdapterResponse(
            text=text,
            tokens_prompt=int(usage.get("promptTokenCount", 0)),
            tokens_completion=int(usage.get("candidatesTokenCount", 0)),
            provider=self.name,
        )


def build_adapter(provider: str, api_key: str, model: str) -> LLMAdapter | None:
    p = (provider or "none").lower()
    if p == "none" or not api_key:
        return None
    if p == "openai":
        return OpenAIAdapter(api_key=api_key, model=model or "gpt-4o-mini")
    if p == "anthropic":
        return AnthropicAdapter(api_key=api_key, model=model or "claude-3-5-sonnet-latest")
    if p == "gemini":
        return GeminiAdapter(api_key=api_key, model=model or "gemini-2.5-flash")
    return None
