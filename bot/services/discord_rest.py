"""Gateway-free Discord REST calls for the standalone refresh cron job.

The cron refresh has no live gateway connection, so it posts its bot-spam report
and invalidation DMs straight through Discord's HTTP API using the bot token.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass

import requests

logger = logging.getLogger(__name__)

API_BASE = "https://discord.com/api/v10"
MESSAGE_MAX_CHARS = 1900


@dataclass(frozen=True)
class FilePost:
    message_id: str | None
    status: int | None

    @property
    def posted(self) -> bool:
        return self.message_id is not None

    @property
    def rejected(self) -> bool:
        return self.status is not None and 400 <= self.status < 500


class DiscordRest:
    def __init__(self, bot_token: str, timeout_s: float = 15.0) -> None:
        self._headers = {
            "Authorization": f"Bot {bot_token}",
            "Content-Type": "application/json",
        }
        self.timeout_s = timeout_s

    def post_channel_message(self, channel_id: int, content: str) -> bool:
        return self._send(channel_id, content)

    def post_channel_file(
        self, channel_id: int, content: str, filename: str, data: bytes, content_type: str
    ) -> FilePost:
        payload = {"content": content, "allowed_mentions": {"parse": []}}
        return self._post_file(f"{API_BASE}/channels/{channel_id}/messages", payload, filename, data, content_type)

    def channel_webhook(self, channel_id: int, name: str) -> tuple[str, str] | None:
        url = f"{API_BASE}/channels/{channel_id}/webhooks"
        try:
            resp = requests.get(url, headers=self._headers, timeout=self.timeout_s)
            if resp.status_code != 200:
                logger.warning(f"could not list webhooks in {channel_id}: {resp.status_code}")
                return None
            for webhook in resp.json():
                if webhook.get("name") == name and webhook.get("token"):
                    return webhook["id"], webhook["token"]
            resp = requests.post(url, headers=self._headers, json={"name": name}, timeout=self.timeout_s)
        except requests.RequestException:
            logger.warning(f"webhook lookup in {channel_id} failed", exc_info=True)
            return None
        if resp.status_code not in (200, 201):
            logger.warning(f"could not create a webhook in {channel_id}: {resp.status_code}")
            return None
        created = resp.json()
        return created["id"], created["token"]

    def post_webhook_file(
        self,
        webhook: tuple[str, str],
        content: str,
        username: str,
        avatar_url: str,
        filename: str,
        data: bytes,
        content_type: str,
    ) -> FilePost:
        webhook_id, token = webhook
        payload = {
            "content": content,
            "username": username,
            "avatar_url": avatar_url,
            "allowed_mentions": {"parse": []},
        }
        url = f"{API_BASE}/webhooks/{webhook_id}/{token}?wait=true"
        return self._post_file(url, payload, filename, data, content_type)

    def _post_file(self, url: str, payload: dict, filename: str, data: bytes, content_type: str) -> FilePost:
        try:
            resp = requests.post(
                url,
                headers={"Authorization": self._headers["Authorization"]},
                data={"payload_json": json.dumps(payload)},
                files={"files[0]": (filename, data, content_type)},
                timeout=self.timeout_s,
            )
        except requests.RequestException as error:
            logger.warning(f"discord file post failed: {type(error).__name__}")
            return FilePost(message_id=None, status=None)
        if resp.status_code not in (200, 201):
            logger.warning(f"discord file post failed: {resp.status_code} {resp.text[:200]}")
            return FilePost(message_id=None, status=resp.status_code)
        return FilePost(message_id=str(resp.json().get("id")), status=resp.status_code)

    def send_dm(self, user_id: int, content: str) -> bool:
        try:
            resp = requests.post(
                f"{API_BASE}/users/@me/channels",
                headers=self._headers,
                json={"recipient_id": str(user_id)},
                timeout=self.timeout_s,
            )
        except requests.RequestException:
            logger.warning(f"could not open DM channel for user {user_id}", exc_info=True)
            return False
        if resp.status_code != 200:
            logger.warning(f"could not open DM channel for user {user_id}: {resp.status_code}")
            return False
        return self._send(resp.json()["id"], content)

    def _send(self, channel_id: int | str, content: str) -> bool:
        if len(content) > MESSAGE_MAX_CHARS:
            content = content[:MESSAGE_MAX_CHARS]
        try:
            resp = requests.post(
                f"{API_BASE}/channels/{channel_id}/messages",
                headers=self._headers,
                json={"content": content},
                timeout=self.timeout_s,
            )
        except requests.RequestException:
            logger.warning(f"discord message send to {channel_id} failed", exc_info=True)
            return False
        if resp.status_code not in (200, 201):
            logger.warning(f"discord message send to {channel_id} failed: {resp.status_code} {resp.text[:200]}")
            return False
        return True
