from __future__ import annotations

from datetime import datetime, timedelta, timezone

from bot.commands.test_group import HALL_OF_FAME
from bot.services.build_questions import ChatMessage, find_questions, needs_nudge
from bot.tasks.build_nudge import BuildNudger


def test_silence_needs_a_nudge():
    messages = [deck("Finkel", at=0), text("Finkel", at=5)]

    assert needs_nudge(messages[0], messages)


def test_plain_advice_counts_as_help():
    messages = [deck("Finkel", at=0), text("LSV", at=20)]

    assert not needs_nudge(messages[0], messages)


def test_reply_to_the_asker_counts_after_another_deck():
    messages = [deck("Finkel", at=0), deck("Reid", at=10), text("LSV", at=20, reply_to="Finkel")]

    assert not needs_nudge(messages[0], messages)


def test_advice_on_another_deck_is_not_help():
    messages = [deck("Finkel", at=0), deck("Reid", at=10), text("LSV", at=20)]

    assert needs_nudge(messages[0], messages)


def test_two_others_talking_is_not_help():
    messages = [deck("Finkel", at=0), text("LSV", at=10, reply_to="Reid"), text("Reid", at=12)]

    assert needs_nudge(messages[0], messages)


def test_another_deck_that_mentions_someone_still_counts_as_another_deck():
    messages = [deck("Finkel", at=0), deck("Reid", at=10, mentions="Nassif"), text("LSV", at=20)]

    assert needs_nudge(messages[0], messages)


def test_help_after_the_hour_is_too_late():
    messages = [deck("Finkel", at=0), text("LSV", at=61, reply_to="Finkel")]

    assert needs_nudge(messages[0], messages)


def test_a_second_deck_from_the_same_player_is_the_same_question():
    messages = [deck("Finkel", at=0), deck("Finkel", at=30)]

    assert find_questions(messages) == [messages[0]]


def test_each_question_is_reported_by_exactly_one_check():
    question = deck("Finkel", at=0)
    nudger = BuildNudger(bot=None, started_at=question.sent_at)
    reported = []

    for minutes in range(5, 90, 5):
        now = question.sent_at + timedelta(minutes=minutes)
        reported.extend(nudger.questions_due([question], now))
        nudger.checked_until = now

    assert reported == [question]


def deck(player: str, *, at: int, mentions: str | None = None) -> ChatMessage:
    return message(player, at, has_attachment=True, mentions=mentions)


def text(player: str, *, at: int, reply_to: str | None = None) -> ChatMessage:
    return message(player, at, reply_to=reply_to)


def message(
    player: str, minute: int, *, has_attachment: bool = False, reply_to: str | None = None, mentions: str | None = None,
) -> ChatMessage:
    return ChatMessage(
        id=minute,
        author_id=HALL_OF_FAME.index(player),
        sent_at=datetime(2026, 12, 1, tzinfo=timezone.utc) + timedelta(minutes=minute),
        content="cut a land",
        has_attachment=has_attachment,
        reply_to_id=HALL_OF_FAME.index(reply_to) if reply_to else None,
        mentioned_ids=frozenset([HALL_OF_FAME.index(mentions)] if mentions else []),
    )
