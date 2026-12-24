from __future__ import annotations

import json
import re
from datetime import datetime, timedelta
from pathlib import Path

from bot.services.build_questions import NUDGE_AFTER, ChatMessage

FOLDER = Path(__file__).parent
DATA = FOLDER / "data"
LABELS_FILE = FOLDER / "labels.json"
UNSEEN_SETS = ("fresh", "older")
MENTION = re.compile(r"<@!?(\d+)>")
CUSTOM_EMOJI = re.compile(r"<a?:(\w+):\d+>")


def load_labels() -> dict[str, dict[str, dict[str, str]]]:
    return json.loads(LABELS_FILE.read_text())


def save_labels(labels: dict[str, dict[str, dict[str, str]]]) -> None:
    LABELS_FILE.write_text(json.dumps(labels, indent=1) + "\n")


class Channel:
    def __init__(self) -> None:
        self.raw = {}
        for path in sorted(DATA.glob("messages*.json")):
            for message in json.loads(path.read_text()):
                if not message["author"].get("bot") and message["type"] in (0, 19):
                    self.raw[int(message["id"])] = message
        self.messages = [to_chat_message(self.raw[message_id]) for message_id in sorted(self.raw)]
        self.position = {message.id: index for index, message in enumerate(self.messages)}

    def conversation(self, question_id: str) -> Conversation | None:
        index = self.position.get(int(question_id))
        if index is None:
            return None
        question = self.messages[index]
        before = [
            message for message in self.messages[max(0, index - 4):index]
            if question.sent_at - message.sent_at <= timedelta(hours=1)
        ]
        after = []
        for message in self.messages[index + 1:]:
            if message.sent_at - question.sent_at > NUDGE_AFTER:
                break
            after.append(message)
        return Conversation(self, before, question, after)


class Conversation:
    def __init__(
        self, channel: Channel, before: list[ChatMessage], question: ChatMessage, after: list[ChatMessage],
    ) -> None:
        self.channel = channel
        self.before = before
        self.question = question
        self.after = after
        self.pseudonyms = {question.author_id: "ASKER"}

    def anonymous(self, message: ChatMessage) -> dict:
        text = MENTION.sub(lambda match: "@" + self._pseudonym(int(match.group(1))), message.content)
        return {
            "minutes": round((message.sent_at - self.question.sent_at).total_seconds() / 60),
            "author": self._pseudonym(message.author_id),
            "replies_to": self._pseudonym(message.reply_to_id) if message.reply_to_id else None,
            "images": len(self.channel.raw[message.id]["attachments"]),
            "text": CUSTOM_EMOJI.sub(r":\1:", text),
        }

    def transcript(self) -> str:
        lines = ["<conversation>"]
        for message in (*self.before, self.question, *self.after):
            shown = self.anonymous(message)
            prefix = "QUESTION " if message is self.question else ""
            reply = f" replying to {shown['replies_to']}" if shown["replies_to"] else ""
            images = f" [{shown['images']} image]" if shown["images"] else ""
            lines.append(f"{prefix}[{shown['minutes']} min] {shown['author']}{reply}:{images} {shown['text']}")
        lines.append("</conversation>")
        return "\n".join(lines)

    def _pseudonym(self, user_id: int) -> str:
        return self.pseudonyms.setdefault(user_id, f"P{len(self.pseudonyms)}")


def question_text(conversation: Conversation) -> str:
    texts = [conversation.question.content]
    for message in conversation.after:
        if message.author_id != conversation.question.author_id:
            break
        if message.sent_at - conversation.question.sent_at > timedelta(minutes=10):
            break
        texts.append(message.content)
    return "\n".join(text for text in texts if text)


def image_attachments(message: dict) -> list[dict]:
    return [item for item in message["attachments"] if (item.get("content_type") or "").startswith("image/")]


def to_chat_message(message: dict) -> ChatMessage:
    replied = message.get("referenced_message")
    return ChatMessage(
        id=int(message["id"]),
        author_id=int(message["author"]["id"]),
        sent_at=datetime.fromisoformat(message["timestamp"]),
        content=message["content"],
        has_attachment=bool(message["attachments"]),
        reply_to_id=int(replied["author"]["id"]) if replied else None,
        mentioned_ids=frozenset(int(user["id"]) for user in message["mentions"]),
    )
