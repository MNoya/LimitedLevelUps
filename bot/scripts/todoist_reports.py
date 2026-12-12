"""Move Discord reports along the board: list the new ones, start one, rename it, post findings, ship it

python -m bot.scripts.todoist_reports list
python -m bot.scripts.todoist_reports start <task_id>
python -m bot.scripts.todoist_reports rename <task_id> <title> <description_file>
python -m bot.scripts.todoist_reports comment <task_id> <comment_file>
python -m bot.scripts.todoist_reports ship <task_id> <comment_file>
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import uuid
from pathlib import Path

import requests

from bot.config import OWNER_DISCORD_ID, USER_AGENT, settings
from bot.listeners.todo_reaction import REPORT_LABEL

API_URL = "https://api.todoist.com/api/v1"
DISCORD_API_URL = "https://discord.com/api/v10"
JUMP_URL_PATTERN = re.compile(r"discord\.com/channels/\d+/(\d+)/(\d+)")


def main() -> None:
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list")
    commands.add_parser("start").add_argument("task_id")
    rename = commands.add_parser("rename")
    rename.add_argument("task_id")
    rename.add_argument("title")
    rename.add_argument("description_file", type=Path)
    for name in ("comment", "ship"):
        command = commands.add_parser(name)
        command.add_argument("task_id")
        command.add_argument("comment_file", type=Path)
    args = parser.parse_args()

    if settings.todoist_api_token is None:
        sys.exit("TODOIST_API_TOKEN is not set in .env")
    client = TodoistClient(settings.todoist_api_token.get_secret_value())
    if args.command == "list":
        reports = client.new_reports()
        add_discord_context(reports)
        print(json.dumps(reports, indent=2, ensure_ascii=False))
    elif args.command == "start":
        client.move(args.task_id, settings.todoist_in_progress_section_id)
        print(f"moved {args.task_id} to In Progress")
    elif args.command == "rename":
        client.rename(args.task_id, args.title, args.description_file.read_text())
        print(f"renamed {args.task_id}")
    elif args.command == "comment":
        client.comment(args.task_id, args.comment_file.read_text())
        print(f"commented on {args.task_id}")
    else:
        client.comment(args.task_id, args.comment_file.read_text())
        client.move(args.task_id, settings.todoist_shipped_section_id)
        client.move_to_top(args.task_id, settings.todoist_shipped_section_id)
        print(f"commented on {args.task_id} and moved it to the top of Shipped")


class TodoistClient:
    def __init__(self, token: str) -> None:
        self.http = requests.Session()
        self.http.headers["Authorization"] = f"Bearer {token}"

    def new_reports(self) -> list[dict]:
        reports = []
        for task in self._tasks_labelled(REPORT_LABEL):
            if task["section_id"] != settings.todoist_section_id:
                continue
            reports.append({"id": task["id"], "title": task["content"], "description": task["description"]})
        return reports

    def move(self, task_id: str, section_id: str) -> None:
        self._post(f"tasks/{task_id}/move", {"section_id": section_id})

    def move_to_top(self, task_id: str, section_id: str) -> None:
        others = [task for task in self._tasks_in(section_id) if task["id"] != task_id]
        others.sort(key=lambda task: task["child_order"])
        order = [{"id": task_id, "child_order": 1}]
        for position, task in enumerate(others, start=2):
            order.append({"id": task["id"], "child_order": position})
        command = {"type": "item_reorder", "uuid": str(uuid.uuid4()), "args": {"items": order}}
        response = self.http.post(f"{API_URL}/sync", data={"commands": json.dumps([command])}, timeout=15)
        response.raise_for_status()

    def rename(self, task_id: str, title: str, description: str) -> None:
        self._post(f"tasks/{task_id}", {"content": title, "description": description})

    def comment(self, task_id: str, comment: str) -> None:
        self._post("comments", {"task_id": task_id, "content": comment})

    def _tasks_labelled(self, label: str) -> list[dict]:
        return self._all_tasks({"label": label, "project_id": settings.todoist_project_id})

    def _tasks_in(self, section_id: str) -> list[dict]:
        return self._all_tasks({"section_id": section_id})

    def _all_tasks(self, filters: dict) -> list[dict]:
        tasks = []
        cursor = None
        while True:
            page = self._get("tasks", {**filters, "cursor": cursor})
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
