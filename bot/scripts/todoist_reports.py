"""List the Discord reports waiting for triage, or close one out with a comment

python -m bot.scripts.todoist_reports list
python -m bot.scripts.todoist_reports finish <task_id> <comment_file>
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import requests

from bot.config import OWNER_DISCORD_ID, USER_AGENT, settings
from bot.listeners.todo_reaction import REPORT_LABEL

API_URL = "https://api.todoist.com/api/v1"
INVESTIGATED_LABEL = "investigated"
DISCORD_API_URL = "https://discord.com/api/v10"
JUMP_URL_PATTERN = re.compile(r"discord\.com/channels/\d+/(\d+)/(\d+)")


def main() -> None:
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list")
    finish = commands.add_parser("finish")
    finish.add_argument("task_id")
    finish.add_argument("comment_file", type=Path)
    args = parser.parse_args()

    if settings.todoist_api_token is None:
        sys.exit("TODOIST_API_TOKEN is not set in .env")
    client = TodoistClient(settings.todoist_api_token.get_secret_value())
    if args.command == "list":
        reports = client.untriaged_reports()
        add_discord_context(reports)
        print(json.dumps(reports, indent=2, ensure_ascii=False))
    else:
        client.finish(args.task_id, args.comment_file.read_text())
        print(f"commented on {args.task_id} and labelled it {INVESTIGATED_LABEL}")


class TodoistClient:
    def __init__(self, token: str) -> None:
        self.http = requests.Session()
        self.http.headers["Authorization"] = f"Bearer {token}"

    def untriaged_reports(self) -> list[dict]:
        reports = []
        for task in self._tasks_labelled(REPORT_LABEL):
            if INVESTIGATED_LABEL in task["labels"]:
                continue
            reports.append({"id": task["id"], "title": task["content"], "description": task["description"]})
        return reports

    def finish(self, task_id: str, comment: str) -> None:
        self._post("comments", {"task_id": task_id, "content": comment})
        task = self._get(f"tasks/{task_id}")
        self._post(f"tasks/{task_id}", {"labels": [*task["labels"], INVESTIGATED_LABEL]})

    def _tasks_labelled(self, label: str) -> list[dict]:
        tasks = []
        cursor = None
        while True:
            params = {"label": label, "project_id": settings.todoist_project_id, "cursor": cursor}
            page = self._get("tasks", params)
            tasks.extend(page["results"])
            cursor = page.get("next_cursor")
            if not cursor:
                return tasks

    def _get(self, path: str, params: dict | None = None) -> dict:
        response = self.http.get(f"{API_URL}/{path}", params=params, timeout=15)
        response.raise_for_status()
        return response.json()

    def _post(self, path: str, payload: dict) -> None:
        response = self.http.post(f"{API_URL}/{path}", json=payload, timeout=15)
        response.raise_for_status()


def add_discord_context(reports: list[dict]) -> None:
    if settings.discord_bot_token_prod is None:
        print("DISCORD_BOT_TOKEN_PROD is not set in .env, so the Discord context is skipped", file=sys.stderr)
        return
    reader = DiscordReader(settings.discord_bot_token_prod.get_secret_value())
    for report in reports:
        match = JUMP_URL_PATTERN.search(report["description"])
        if match is None:
            continue
        channel_id, message_id = match.groups()
        try:
            report["messages_before"] = reader.messages_before(channel_id, message_id)
            report["owner_followups"] = reader.owner_messages_after(channel_id, message_id)
        except requests.HTTPError as error:
            report["discord_context"] = f"unavailable: {error}"


class DiscordReader:
    CONTEXT_MESSAGES = 25
    MAX_PAGES_AFTER = 5

    def __init__(self, token: str) -> None:
        self.http = requests.Session()
        self.http.headers["Authorization"] = f"Bot {token}"
        self.http.headers["User-Agent"] = f"DiscordBot ({settings.public_site_url}, {USER_AGENT})"

    def messages_before(self, channel_id: str, message_id: str) -> list[dict]:
        page = self._messages(channel_id, {"before": message_id, "limit": self.CONTEXT_MESSAGES})
        return [message_summary(message) for message in page]

    def owner_messages_after(self, channel_id: str, message_id: str) -> list[dict]:
        followups = []
        after = message_id
        for _ in range(self.MAX_PAGES_AFTER):
            page = self._messages(channel_id, {"after": after, "limit": 100})
            if not page:
                break
            for message in page:
                if message["author"]["id"] == str(OWNER_DISCORD_ID):
                    followups.append(message_summary(message))
            after = page[-1]["id"]
        return followups

    def _messages(self, channel_id: str, params: dict) -> list[dict]:
        response = self.http.get(f"{DISCORD_API_URL}/channels/{channel_id}/messages", params=params, timeout=15)
        response.raise_for_status()
        return sorted(response.json(), key=lambda message: int(message["id"]))


def message_summary(message: dict) -> dict:
    summary = {"author": message["author"]["username"], "sent_at": message["timestamp"], "content": message["content"]}
    poll = message.get("poll")
    if poll:
        summary["poll"] = poll["question"].get("text", "")
    attachments = [attachment["url"] for attachment in message.get("attachments", [])]
    if attachments:
        summary["attachments"] = attachments
    replied = message.get("referenced_message")
    if replied:
        summary["replying_to"] = f"{replied['author']['username']}: {replied['content']}"
    return summary


if __name__ == "__main__":
    main()
