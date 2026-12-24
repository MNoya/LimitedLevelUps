from __future__ import annotations

from datetime import timedelta

import discord

from bot.services.build_questions import to_chat_message


async def follow_ups(question: discord.Message) -> list[discord.Message]:
    same_question = timedelta(minutes=10)
    command_prefix = "!"
    found = []
    async for message in question.channel.history(
        after=question, before=question.created_at + same_question, oldest_first=True, limit=10,
    ):
        answers_someone_else = to_chat_message(message).reply_to_id not in (None, message.author.id)
        if message.author != question.author or answers_someone_else:
            break
        if not message.content.startswith(command_prefix):
            found.append(message)
    return found


def question_text(posts: list[discord.Message], *, clean: bool = False) -> str:
    texts = [post.clean_content if clean else post.content for post in posts]
    return "\n".join(text for text in texts if text)
