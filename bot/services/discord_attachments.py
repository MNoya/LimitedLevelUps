from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

REFRESH_ENDPOINT = "https://discord.com/api/v10/attachments/refresh-urls"
USER_AGENT = "DiscordBot (https://limitedlevelups.com, 1.0)"
RATE_LIMIT_RETRIES = 5


def refresh_attachment_urls(urls: list[str], token: str) -> dict[str, str]:
    refreshed: dict[str, str] = {}
    for start in range(0, len(urls), 50):
        body = _post_refresh(urls[start : start + 50], token)
        for row in body["refreshed_urls"]:
            refreshed[row["original"]] = row["refreshed"]
    return refreshed


def _post_refresh(chunk: list[str], token: str) -> dict:
    req = urllib.request.Request(
        REFRESH_ENDPOINT,
        data=json.dumps({"attachment_urls": chunk}).encode(),
        headers={"Authorization": f"Bot {token}", "Content-Type": "application/json", "User-Agent": USER_AGENT},
        method="POST",
    )
    for attempt in range(RATE_LIMIT_RETRIES + 1):
        try:
            return json.loads(urllib.request.urlopen(req).read())
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == RATE_LIMIT_RETRIES:
                raise
            time.sleep(float(error.headers.get("Retry-After", 1)))
    raise AssertionError("unreachable")


def attachment_identity(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.netloc}{parts.path}"
