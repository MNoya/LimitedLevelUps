from __future__ import annotations

import logging
import re
from pathlib import Path

from bot.config import Settings
from bot.services.pod_deck_color import GUILDS, PAIR_EMOJI_NAME
from bot.services.workers_ai import WORKERS_AI_ERRORS, ask_workers_ai, failure_reason, workers_ai_configured

log = logging.getLogger(__name__)

TITLE_PROMPT = (Path(__file__).parents[1] / "data" / "deck_title_prompt.txt").read_text()
COLOR_LETTERS = {"white": "W", "blue": "U", "black": "B", "red": "R", "green": "G"}


def deck_title(question: str, player: str, settings: Settings) -> str | None:
    answer = ask_for_title(question, settings)
    return title_from_answer(answer, player) if answer else None


def ask_for_title(question: str, settings: Settings) -> str | None:
    if not question.strip() or not workers_ai_configured(settings):
        return None
    messages = [
        {"role": "system", "content": TITLE_PROMPT},
        {"role": "user", "content": f"<post>\n{question}\n</post>"},
    ]
    try:
        return ask_workers_ai(messages, settings, model="@cf/google/gemma-4-26b-a4b-it", max_tokens=60, timeout_s=10)
    except WORKERS_AI_ERRORS as error:
        log.warning(f"build-nudge: title failed, {failure_reason(error)}")
        return None


def asks_nothing(answer: str) -> bool:
    return answer.strip(" \n\"'.").upper() == "NONE"


def title_from_answer(answer: str, player: str) -> str | None:
    title = clean_title(answer)
    return with_player_name(title, player) if title else None


def clean_title(answer: str) -> str | None:
    max_title = 80
    title = " ".join(answer.split()).strip("\"'")
    if not title or asks_nothing(answer) or len(title) > max_title:
        return None
    title = normalize_color_pairs(title)
    return title[0].upper() + title[1:]


def with_player_name(title: str, player: str) -> str:
    names_the_deck = re.match(r"[^:?]+: ", title) or re.search(r"\b[WUBRG]{2}[wubrg]?\b", title)
    return title if names_the_deck else f"{player} - {title}"


def normalize_color_pairs(title: str) -> str:
    for letters, guild in GUILDS:
        title = re.sub(rf"\b{guild}\b", letters, title, flags=re.IGNORECASE)
    title = re.sub(r"\bselesnia\b", "WG", title, flags=re.IGNORECASE)
    color = "|".join(COLOR_LETTERS)
    title = re.sub(
        rf"\b({color})[ /-]({color})\b",
        lambda match: COLOR_LETTERS[match[1].lower()] + COLOR_LETTERS[match[2].lower()],
        title, flags=re.IGNORECASE,
    )
    return re.sub(r"\b[WUBRG]{2}\b", in_mana_order, title)


def in_mana_order(pair: re.Match) -> str:
    emoji_name = PAIR_EMOJI_NAME.get(frozenset(pair[0]))
    return emoji_name.removeprefix("mana").upper() if emoji_name else pair[0]
