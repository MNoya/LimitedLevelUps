"""FLEX pods draft whichever set the signed-up players rate highest on their website Set Tier Lists"""
from __future__ import annotations

import enum
import logging
import math
from dataclasses import dataclass, replace

import discord
from sqlalchemy import select, text
from sqlalchemy.exc import ProgrammingError

from bot.commands.messages import MSG_FLEX_HEADING, MSG_FLEX_RANK_SETS_BUTTON, MSG_FLEX_STANDING
from bot.config import settings
from bot.discord_helpers import EM_SPACE
from bot.database import SessionLocal
from bot.models import PodDraftEvent, PodSignal, PodSignalMember
from bot.services import pod_format_interest as fi
from bot.services.pod_signals import RSVP_YES
from bot.sets import ALL_SETS, active_set_code, is_draftable_set

log = logging.getLogger(__name__)

SET_TIER_LIST_URL = f"{settings.public_site_url.rstrip('/')}/set-tier-list"


@dataclass(frozen=True)
class FlexStanding:
    code: str
    average: float
    rankers: int
    voters: tuple[str, ...] = ()


@dataclass(frozen=True)
class FlexRace:
    shown: list[FlexStanding]
    ranked: list[FlexStanding]


def standings_block(standings: list[FlexStanding] | None) -> str:
    """The Format Flexible heading over the top three sets, shared by every surface a FLEX pod shows its race on"""
    lines = [MSG_FLEX_HEADING.format(emoji=fi.FLEXIBLE_EMOJI, url=SET_TIER_LIST_URL)]
    medals = ("🥇", "🥈", "🥉")
    for medal, standing in zip(medals, standings or []):
        average = f"{standing.average:.1f}"
        if medal == medals[0]:
            average = f"**{average}**"
        line = MSG_FLEX_STANDING.format(
            medal=medal, symbol=fi.format_emoji(standing.code), code=standing.code, gap=EM_SPACE, average=average)
        if standing.voters:
            line = f"{line}{EM_SPACE}{', '.join(standing.voters)}"
        lines.append(line)
    return "\n".join(lines)


def rank_sets_button(row: int | None = None) -> discord.ui.Button:
    return discord.ui.Button(
        label=MSG_FLEX_RANK_SETS_BUTTON, emoji=fi.FLEXIBLE_EMOJI, url=SET_TIER_LIST_URL, row=row)


def is_rank_sets_button(item: discord.ui.Item) -> bool:
    return getattr(item, "url", None) == SET_TIER_LIST_URL


def rank_flex_sets(scores_by_player: dict[str, dict[str, int]]) -> list[FlexStanding]:
    """Average each draftable set over its rankers, so one player's S can't outvote a set half the table ranked"""
    release_order = {seed.code: index for index, seed in enumerate(ALL_SETS)}
    scores_by_set: dict[str, list[int]] = {}
    voters = 0
    for scores in scores_by_player.values():
        ranked = {code: score for code, score in scores.items() if score > 0 and code in release_order}
        if ranked:
            voters += 1
        for code, score in ranked.items():
            scores_by_set.setdefault(code, []).append(score)
    standings = [
        FlexStanding(code=code, average=sum(scores) / len(scores), rankers=len(scores))
        for code, scores in scores_by_set.items()
        if is_draftable_set(code)
    ]
    broad = [standing for standing in standings if standing.rankers >= math.ceil(voters / 2)]
    contenders = broad or standings
    contenders.sort(key=lambda standing: (-standing.average, -standing.rankers, -release_order[standing.code]))
    return contenders


def flex_standings_for_event_sync(event_id: str) -> list[FlexStanding]:
    return flex_race_for_event_sync(event_id).shown


def flex_race_for_event_sync(event_id: str) -> FlexRace:
    """The race a card shows next to the full ranking the lobby's vote buttons offer"""
    signups = _signups_sync(event_id)
    if not signups:
        return FlexRace(shown=[], ranked=[])
    picks = {player: code for player, code in _pod_picks_sync(event_id).items() if player in signups}
    scores_by_player = with_pod_picks(_set_tier_scores_sync(list(signups)), picks)
    voters_by_code: dict[str, list[str]] = {}
    for player, code in picks.items():
        voters_by_code.setdefault(code, []).append(signups[player])
    ranked = [
        replace(standing, voters=tuple(voters_by_code.get(standing.code, ())))
        for standing in rank_flex_sets(scores_by_player)
    ]
    shown = ranked if _voter_count(scores_by_player) >= 2 else []
    return FlexRace(shown=shown, ranked=ranked)


def flex_standings_for_players_sync(discord_ids: list[str]) -> list[FlexStanding]:
    """The race a card shows, held back until two signups have voted so a lone creator's list never reads as one"""
    scores_by_player = _set_tier_scores_sync(discord_ids) if discord_ids else {}
    if _voter_count(scores_by_player) < 2:
        return []
    return rank_flex_sets(scores_by_player)


def leading_set_for_event_sync(event_id: str) -> str:
    """The set a FLEX pod drafts right now; the latest set until anyone signed up has voted"""
    ranked = flex_race_for_event_sync(event_id).ranked
    if not ranked:
        return active_set_code()
    return ranked[0].code


def with_pod_picks(scores_by_player: dict[str, dict[str, int]], picks: dict[str, str]) -> dict[str, dict[str, int]]:
    """A set voted on the lobby card counts as an S from that player, on top of their Set Tier List"""
    s_tier_score = 10
    merged = {player: dict(scores) for player, scores in scores_by_player.items()}
    for player, code in picks.items():
        merged.setdefault(player, {})[code] = s_tier_score
    return merged


class PodVote(enum.Enum):
    CAST = "cast"
    TAKEN_BACK = "taken_back"
    NOT_SIGNED_UP = "not_signed_up"


def toggle_pod_vote_sync(event_id: str, discord_id: str, code: str) -> PodVote:
    """Cast a signed-up player's vote for this pod, or take it back when they press the set they already back"""
    if discord_id not in _signups_sync(event_id):
        return PodVote.NOT_SIGNED_UP
    code = code.upper()
    taking_back = _pod_picks_sync(event_id).get(discord_id) == code
    with SessionLocal() as session:
        statement = REMOVE_PICK_SQL if taking_back else RECORD_PICK_SQL
        session.execute(statement, {"event_id": event_id, "discord_id": discord_id, "code": code})
        session.commit()
    return PodVote.TAKEN_BACK if taking_back else PodVote.CAST


def _voter_count(scores_by_player: dict[str, dict[str, int]]) -> int:
    voters = 0
    for scores in scores_by_player.values():
        if any(score > 0 for score in scores.values()):
            voters += 1
    return voters


REMOVE_PICK_SQL = text("""
    update pod_draft_events
    set settings = settings #- array['flex_picks', cast(:discord_id as text)]
    where id = :event_id
""")

RECORD_PICK_SQL = text("""
    update pod_draft_events
    set settings = settings || jsonb_build_object(
        'flex_picks',
        coalesce(settings -> 'flex_picks', '{}'::jsonb)
            || jsonb_build_object(cast(:discord_id as text), cast(:code as text))
    )
    where id = :event_id
""")


def _pod_picks_sync(event_id: str) -> dict[str, str]:
    with SessionLocal() as session:
        stored = session.execute(
            select(PodDraftEvent.settings["flex_picks"]).where(PodDraftEvent.id == event_id)
        ).scalar_one_or_none()
    return dict(stored or {})


def _signups_sync(event_id: str) -> dict[str, str]:
    """Display name by Discord id for every Yes signup, the only players whose votes count"""
    with SessionLocal() as session:
        rows = session.execute(
            select(PodSignalMember.discord_user_id, PodSignalMember.display_name)
            .join(PodSignal, PodSignal.id == PodSignalMember.signal_id)
            .where(PodSignal.event_id == event_id, PodSignalMember.rsvp == RSVP_YES)
        ).all()
    return {discord_id: name for discord_id, name in rows}


SET_TIER_SCORES_SQL = text("""
    select i.provider_id, t.set_code, t.score
    from set_tiers t
    join auth.identities i on i.user_id = t.user_id and i.provider = 'discord'
    where i.provider_id = any(:discord_ids)
""")


def _set_tier_scores_sync(discord_ids: list[str]) -> dict[str, dict[str, int]]:
    """Supabase owns ``auth``, so a developer database without it reads as nobody having a list"""
    with SessionLocal() as session:
        try:
            rows = session.execute(SET_TIER_SCORES_SQL, {"discord_ids": discord_ids}).all()
        except ProgrammingError:
            session.rollback()
            log.warning("pod-flex: no auth schema, FLEX falls back to the latest set")
            return {}
    scores_by_player: dict[str, dict[str, int]] = {}
    for discord_id, set_code, score in rows:
        scores_by_player.setdefault(str(discord_id), {})[set_code.upper()] = score
    return scores_by_player
