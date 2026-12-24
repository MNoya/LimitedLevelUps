from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timedelta

import discord

DECK_LINK = re.compile(r"17lands\.com/|sealeddeck\.tech|draftmancer|limitedlevelups\.com", re.IGNORECASE)
NUDGE_AFTER = timedelta(hours=1)
SAME_QUESTION_WINDOW = timedelta(hours=3)
CONVERSATION_WINDOW = timedelta(minutes=10)


@dataclass(frozen=True)
class ChatMessage:
    id: int
    author_id: int
    sent_at: datetime
    content: str
    has_attachment: bool = False
    reply_to_id: int | None = None
    mentioned_ids: frozenset[int] = frozenset()

    @property
    def shows_deck(self) -> bool:
        return self.has_attachment or DECK_LINK.search(self.content) is not None

    @property
    def addressed_ids(self) -> frozenset[int]:
        if self.reply_to_id is None:
            return self.mentioned_ids
        return self.mentioned_ids | {self.reply_to_id}

    def addresses(self, user_id: int) -> bool:
        return user_id in self.addressed_ids


def find_questions(messages: list[ChatMessage]) -> list[ChatMessage]:
    last_asked: dict[int, datetime] = {}
    questions = []
    for message in messages:
        replies_to_someone_else = message.reply_to_id not in (None, message.author_id)
        if not message.shows_deck or replies_to_someone_else:
            continue
        previous = last_asked.get(message.author_id)
        if previous is not None and message.sent_at - previous < SAME_QUESTION_WINDOW:
            continue
        last_asked[message.author_id] = message.sent_at
        questions.append(message)
    return questions


def needs_nudge(question: ChatMessage, messages: list[ChatMessage]) -> bool:
    deadline = question.sent_at + NUDGE_AFTER
    talked_to_someone_else: dict[int, datetime] = {}
    another_deck_posted = False
    for message in messages:
        if message.id <= question.id or message.author_id == question.author_id:
            continue
        if message.sent_at > deadline:
            break
        if message.addresses(question.author_id):
            return False
        if message.shows_deck and message.reply_to_id is None:
            another_deck_posted = True
        if message.addressed_ids:
            for user_id in (message.author_id, *message.addressed_ids):
                talked_to_someone_else[user_id] = message.sent_at
            continue
        talked_at = talked_to_someone_else.get(message.author_id)
        in_other_conversation = talked_at is not None and message.sent_at - talked_at <= CONVERSATION_WINDOW
        if not another_deck_posted and not in_other_conversation:
            return False
    return True


def to_chat_message(message: discord.Message) -> ChatMessage:
    replied = message.reference.resolved if message.reference else None
    return ChatMessage(
        id=message.id,
        author_id=message.author.id,
        sent_at=message.created_at,
        content=message.content,
        has_attachment=bool(message.attachments),
        reply_to_id=replied.author.id if isinstance(replied, discord.Message) else None,
        mentioned_ids=frozenset(message.raw_mentions),
    )
