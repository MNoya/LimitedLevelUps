from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

import discord

from bot import emojis
from bot.services import pod_vote_card


START_BUTTON_ID = "pod_queue:start"
WAIT_BUTTON_ID = "pod_queue:wait"
START_LABEL = "Start now"
WAIT_LABEL = "Wait"
START_EMOJI = "⚡"
WAIT_EMOJI = "⏳"
START_COLUMN = f"{START_EMOJI} {START_LABEL}"
WAIT_COLUMN = f"{WAIT_EMOJI} {WAIT_LABEL}"
VOTE_PROMPT = "{count} players joined. Start now or wait for {full}?"
VOTE_GATHERING = "Draftmancer lobby opens with {needed} votes"
VOTE_STARTED = "⚡ Starting with {count} players"


@dataclass(frozen=True)
class QueueVotes:
    start: tuple[str, ...] = ()
    wait: tuple[str, ...] = ()

    @classmethod
    def read(cls, card: discord.Embed) -> QueueVotes:
        return cls(
            tuple(pod_vote_card.voter_ids_from_field(card, START_COLUMN)),
            tuple(pod_vote_card.voter_ids_from_field(card, WAIT_COLUMN)),
        )

    def toggled(self, user_id: str, *, start: bool) -> QueueVotes:
        was_on_side = user_id in (self.start if start else self.wait)
        others = self.kept_for(voter for voter in self.start + self.wait if voter != user_id)
        if was_on_side:
            return others
        if start:
            return QueueVotes(others.start + (user_id,), others.wait)
        return QueueVotes(others.start, others.wait + (user_id,))

    def kept_for(self, player_ids: Iterable[str]) -> QueueVotes:
        players = set(player_ids)
        return QueueVotes(
            tuple(voter for voter in self.start if voter in players),
            tuple(voter for voter in self.wait if voter in players),
        )

    def starts(self, player_count: int) -> bool:
        return len(self.start) >= votes_needed(player_count)


def votes_needed(player_count: int) -> int:
    return player_count // 2 + 1


def build_vote_embed(votes: QueueVotes, player_count: int, full: int) -> discord.Embed:
    prompt = VOTE_PROMPT.format(count=emojis.mana_number(player_count), full=emojis.mana_number(full))
    gathering = VOTE_GATHERING.format(needed=votes_needed(player_count))
    embed = discord.Embed(color=discord.Color.green(), description=f"### {prompt}\n{gathering}")
    _set_columns(embed, votes)
    pod_vote_card.add_rally_line(embed)
    return embed


def build_started_embed(votes: QueueVotes, player_count: int) -> discord.Embed:
    heading = VOTE_STARTED.format(count=emojis.mana_number(player_count))
    embed = discord.Embed(color=discord.Color.green(), description=f"### {heading}")
    _set_columns(embed, votes)
    return embed


async def open_vote_cards(thread: discord.Thread, bot_user_id: int) -> list[discord.Message]:
    cards = []
    async for message in thread.history(limit=100):
        if message.author.id == bot_user_id and message.embeds and START_BUTTON_ID in pod_vote_card.button_ids(message):
            cards.append(message)
    return cards


def _set_columns(embed: discord.Embed, votes: QueueVotes) -> None:
    pod_vote_card.set_columns(embed, [
        (START_COLUMN, [f"<@{voter}>" for voter in votes.start]),
        (WAIT_COLUMN, [f"<@{voter}>" for voter in votes.wait]),
    ])
