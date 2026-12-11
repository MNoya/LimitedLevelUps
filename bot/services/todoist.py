from __future__ import annotations

import aiohttp

TASKS_URL = "https://api.todoist.com/api/v1/tasks"


async def create_task(
    token: str, content: str, description: str, project_id: str, section_id: str, labels: list[str]
) -> None:
    payload = {
        "content": content,
        "description": description,
        "project_id": project_id,
        "section_id": section_id,
        "labels": labels,
    }
    headers = {"Authorization": f"Bearer {token}"}
    timeout = aiohttp.ClientTimeout(total=15)
    async with aiohttp.ClientSession(timeout=timeout) as http:
        async with http.post(TASKS_URL, json=payload, headers=headers) as resp:
            resp.raise_for_status()
