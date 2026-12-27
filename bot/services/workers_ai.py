from __future__ import annotations

import requests

from bot.config import Settings

WORKERS_AI_ERRORS = (requests.RequestException, LookupError, TypeError, ValueError)


def workers_ai_configured(settings: Settings) -> bool:
    return bool(settings.workers_ai_account_id and settings.workers_ai_token)


def ask_workers_ai(
    messages: list[dict], settings: Settings, *, model: str, max_tokens: int, timeout_s: int,
) -> str:
    response = requests.post(
        f"https://api.cloudflare.com/client/v4/accounts/{settings.workers_ai_account_id}/ai/v1/chat/completions",
        headers={"Authorization": f"Bearer {settings.workers_ai_token.get_secret_value()}"},
        json={
            "model": model,
            "max_tokens": max_tokens,
            "temperature": 0,
            "chat_template_kwargs": {"enable_thinking": False},
            "messages": messages,
        },
        timeout=timeout_s,
    )
    response.raise_for_status()
    return response.json()["choices"][0]["message"]["content"] or ""


def failure_reason(error: Exception) -> str:
    response = getattr(error, "response", None)
    if response is None:
        return type(error).__name__
    details = " ".join(response.text.split())[:200]
    return f"{type(error).__name__} {response.status_code} {details}"
