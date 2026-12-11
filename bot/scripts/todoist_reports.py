"""List the Discord reports waiting for triage, or close one out with a comment

    python -m bot.scripts.todoist_reports list
    python -m bot.scripts.todoist_reports finish <task_id> <comment_file>
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import requests

from bot.config import settings
from bot.listeners.todo_reaction import REPORT_LABEL

API_URL = "https://api.todoist.com/api/v1"
INVESTIGATED_LABEL = "investigated"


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
        print(json.dumps(client.untriaged_reports(), indent=2, ensure_ascii=False))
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


if __name__ == "__main__":
    main()
