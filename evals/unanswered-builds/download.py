import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone

import requests
from conversations import DATA, Channel, image_attachments, load_labels
from titles import load_title_labels

from bot.config import settings

CHANNEL_ID = "775803751948615680"
DISCORD_EPOCH_MS = 1420070400000


def main() -> None:
    DATA.mkdir(exist_ok=True)
    labels = load_labels()
    question_ids = [int(question_id) for questions in labels.values() for question_id in questions]
    if "--images" not in sys.argv:
        oldest = min(question_ids)
        if len(sys.argv) > 1:
            oldest = min(oldest, snowflake(date.fromisoformat(sys.argv[1])))
        download_messages(oldest)
    channel = Channel()
    missing = [question_id for question_id in question_ids if question_id not in channel.position]
    print(f"{len(channel.messages)} player messages, {len(missing)} labeled questions no longer in Discord {missing}")
    if "--images" in sys.argv:
        download_images(channel, [*question_ids, *map(int, load_title_labels())])


def snowflake(day: date) -> int:
    start = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    return (int(start.timestamp() * 1000) - DISCORD_EPOCH_MS) << 22


def download_messages(oldest: int) -> None:
    pause_seconds = 1.2
    context_before = 60 * 60 * 1000 << 22
    session = requests.Session()
    session.headers["Authorization"] = f"Bot {settings.discord_bot_token_prod.get_secret_value()}"
    messages = []
    before = None
    while before is None or before > oldest - context_before:
        params = {"limit": 100, **({"before": before} if before else {})}
        url = f"https://discord.com/api/v10/channels/{CHANNEL_ID}/messages"
        response = session.get(url, params=params, timeout=20)
        if response.status_code == 429:
            time.sleep(response.json()["retry_after"] + 3)
            continue
        response.raise_for_status()
        page = response.json()
        if not page:
            break
        messages.extend(page)
        before = int(page[-1]["id"])
        time.sleep(pause_seconds)
    (DATA / "messages.json").write_text(json.dumps(messages))


def download_images(channel: Channel, question_ids: list[int]) -> None:
    folder = DATA / "images"
    folder.mkdir(exist_ok=True)
    wanted = {}
    for question_id in question_ids:
        conversation = channel.conversation(str(question_id))
        if conversation is None:
            continue
        for message in (*conversation.before, conversation.question, *conversation.after):
            for attachment in image_attachments(channel.raw[message.id]):
                wanted[attachment["id"]] = attachment
    with ThreadPoolExecutor(8) as pool:
        saved = list(pool.map(save_image, wanted.values()))
    print(f"{sum(saved)} of {len(saved)} images saved")


def save_image(attachment: dict) -> bool:
    target = DATA / "images" / attachment["id"]
    if target.exists():
        return True
    max_width = 1600
    width = min(max_width, attachment["width"])
    height = round(attachment["height"] * width / attachment["width"])
    size = {"format": "webp", "width": width, "height": height}
    try:
        response = requests.get(attachment["proxy_url"], params=size, timeout=30)
        response.raise_for_status()
    except requests.RequestException as error:
        print("image failed", attachment["id"], type(error).__name__)
        return False
    target.write_bytes(response.content)
    return True


if __name__ == "__main__":
    main()
