from __future__ import annotations

import aiohttp

API_URL = "https://api.todoist.com/api/v1"


async def create_task(
    token: str, content: str, description: str, project_id: str, section_id: str, labels: list[str]
) -> str:
    payload = {
        "content": content,
        "description": description,
        "project_id": project_id,
        "section_id": section_id,
        "labels": labels,
    }
    async with _session(token) as http:
        async with http.post(f"{API_URL}/tasks", json=payload) as resp:
            resp.raise_for_status()
            return (await resp.json())["id"]


async def attach_file(token: str, task_id: str, file_name: str, data: bytes, content_type: str) -> None:
    form = aiohttp.FormData()
    form.add_field("file", data, filename=file_name, content_type=content_type)
    async with _session(token) as http:
        async with http.post(f"{API_URL}/uploads", data=form) as resp:
            resp.raise_for_status()
            uploaded = await resp.json()
        comment = {"task_id": task_id, "content": file_name, "attachment": uploaded}
        async with http.post(f"{API_URL}/comments", json=comment) as resp:
            resp.raise_for_status()


def _session(token: str) -> aiohttp.ClientSession:
    return aiohttp.ClientSession(
        headers={"Authorization": f"Bearer {token}"}, timeout=aiohttp.ClientTimeout(total=30)
    )
