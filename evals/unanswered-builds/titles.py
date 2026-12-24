from __future__ import annotations

import hashlib
import json
from concurrent.futures import ThreadPoolExecutor

from conversations import DATA, FOLDER, Channel, question_text

from bot.config import settings
from bot.services.deck_title import deck_title

TITLES_FILE = DATA / "titles.json"
LABELS_FILE = FOLDER / "title_labels.json"
NO_TITLE = "Player's Deck Dec 24"


def load_title_labels() -> dict[str, dict[str, str]]:
    return json.loads(LABELS_FILE.read_text())


def save_title_label(question_id: str, title: str | None, by: str, label: str) -> None:
    labels = load_title_labels()
    if labels[question_id].get("title") != title_hash(title):
        labels[question_id] = {"title": title_hash(title)}
    labels[question_id][by] = label
    LABELS_FILE.write_text(json.dumps(labels, indent=1) + "\n")


def title_hash(title: str | None) -> str:
    return hashlib.sha256((title or NO_TITLE).encode()).hexdigest()[:12]


def question_texts(channel: Channel) -> dict[str, str]:
    texts = {}
    for question_id in load_title_labels():
        conversation = channel.conversation(question_id)
        if conversation is not None:
            texts[question_id] = question_text(conversation)
    return texts


def load_titles(texts: dict[str, str], *, write_again: bool) -> dict[str, str | None]:
    titles = json.loads(TITLES_FILE.read_text()) if TITLES_FILE.exists() and not write_again else {}
    missing = [question_id for question_id in texts if question_id not in titles]
    with ThreadPoolExecutor(6) as pool:
        written = pool.map(lambda question_id: deck_title(texts[question_id], "Player", settings), missing)
        titles.update(zip(missing, written))
    TITLES_FILE.write_text(json.dumps(titles, indent=1))
    return titles
