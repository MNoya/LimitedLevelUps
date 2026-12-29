"""Links an unlinked Draftmancer seat to the player who signed up for that same pod under the same name."""
from __future__ import annotations

import logging
from collections import Counter
from typing import NamedTuple, Sequence

import discord
from sqlalchemy import select
from sqlalchemy.orm import Session

from bot.database import SessionLocal
from bot.discord_helpers import extract_avatar_hash
from bot.models import Player, PodSignal, PodSignalMember
from bot.services.pod_drafts import attach_arena_alias, full_arena_handle, normalize_player_name, player_for_name
from bot.services.pod_signals import RSVP_MAYBE, RSVP_YES


log = logging.getLogger(__name__)


class SignupMatch(NamedTuple):
    discord_id: str
    display_name: str


def signup_matches(session: Session, event_id: str, arena_names: Sequence[str]) -> dict[str, SignupMatch]:
    """The signup behind each unlinked seat. Only a full Arena handle whose whole name belongs to exactly one
    seat and one signup of this pod counts, so a common name shared by two people stays unlinked."""
    signups = session.execute(
        select(PodSignalMember.discord_user_id, PodSignalMember.display_name, Player.id)
        .join(PodSignal, PodSignal.id == PodSignalMember.signal_id)
        .outerjoin(Player, Player.discord_id == PodSignalMember.discord_user_id)
        .where(PodSignal.event_id == event_id, PodSignalMember.rsvp.in_((RSVP_YES, RSVP_MAYBE)))
    ).all()
    signups_per_name = Counter(normalize_player_name(display_name) for _, display_name, _ in signups)
    seats_per_name = Counter(normalize_player_name(arena_name) for arena_name in arena_names)
    unlinked_signups = {
        normalize_player_name(display_name): SignupMatch(discord_id, display_name)
        for discord_id, display_name, player_id in signups if player_id is None
    }

    matches: dict[str, SignupMatch] = {}
    for arena_name in arena_names:
        name = normalize_player_name(arena_name)
        signup = unlinked_signups.get(name)
        if signup is None or not full_arena_handle(arena_name):
            continue
        if signups_per_name[name] > 1 or seats_per_name[name] > 1:
            continue
        if player_for_name(session, arena_name) is None:
            matches[arena_name] = signup
    return matches


def signup_matches_sync(event_id: str, arena_names: Sequence[str]) -> dict[str, SignupMatch]:
    with SessionLocal() as session:
        return signup_matches(session, event_id, arena_names)


def link_signed_up_seats_sync(event_id: str, arena_names: Sequence[str], guild: discord.Guild) -> None:
    with SessionLocal() as session:
        for arena_name, signup in signup_matches(session, event_id, arena_names).items():
            member = guild.get_member(int(signup.discord_id))
            if member is None:
                continue
            attach_arena_alias(
                session,
                discord_id=signup.discord_id,
                discord_username=member.name,
                display_name=member.display_name,
                avatar_hash=extract_avatar_hash(member),
                arena_name=arena_name,
            )
            log.info(f"[LINK] signup_seat_linked event={event_id} member={member} arena={arena_name!r}")
        session.commit()
