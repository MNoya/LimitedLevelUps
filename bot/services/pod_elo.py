from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import NamedTuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from bot.database import SessionLocal
from bot.models import Player, PodDraftEvent, PodDraftMatch, PodDraftParticipant
from bot.services.pod_drafts import normalize_player_name, player_for_name
from bot.services.pod_swiss import BYE_NAME, SKIPPED_SENTINEL

START_RATING = 1500
PROVISIONAL_MATCHES = 10
PROVISIONAL_K = 40
ESTABLISHED_K = 24
GUEST_PREFIX = "guest:"


class RatedMatch(NamedTuple):
    played_at: datetime
    event_id: str
    round: int
    pairing_index: int
    winner: str
    loser: str


@dataclass
class PlayerRating:
    key: str
    rating: float = START_RATING
    wins: int = 0
    losses: int = 0

    @property
    def matches(self) -> int:
        return self.wins + self.losses


def expected_score(rating: float, opponent_rating: float) -> float:
    return 1 / (1 + 10 ** ((opponent_rating - rating) / 400))


def k_factor(matches_played: int) -> int:
    if matches_played < PROVISIONAL_MATCHES:
        return PROVISIONAL_K
    return ESTABLISHED_K


def replay_order(match: RatedMatch) -> tuple:
    return match.played_at, match.event_id, match.round, match.pairing_index


def replay(matches: Iterable[RatedMatch]) -> dict[str, PlayerRating]:
    ratings: dict[str, PlayerRating] = {}
    for match in sorted(matches, key=replay_order):
        winner = ratings.setdefault(match.winner, PlayerRating(match.winner))
        loser = ratings.setdefault(match.loser, PlayerRating(match.loser))
        apply_result(winner, loser)
    return ratings


def apply_result(winner: PlayerRating, loser: PlayerRating) -> None:
    winner_expected = expected_score(winner.rating, loser.rating)
    winner_gain = k_factor(winner.matches) * (1 - winner_expected)
    loser_drop = k_factor(loser.matches) * (1 - winner_expected)
    winner.rating += winner_gain
    loser.rating -= loser_drop
    winner.wins += 1
    loser.losses += 1


def head_to_head(matches: Iterable[RatedMatch], key: str, opponent_key: str) -> tuple[int, int]:
    wins = losses = 0
    for match in matches:
        if match.winner == key and match.loser == opponent_key:
            wins += 1
        elif match.winner == opponent_key and match.loser == key:
            losses += 1
    return wins, losses


def player_head_to_head(session: Session, player_id: str, opponent_id: str) -> tuple[int, int]:
    return head_to_head(load_rated_matches(session), player_id, opponent_id)


class OpponentRecord(NamedTuple):
    name: str
    slug: str | None
    wins: int
    losses: int


def opponent_records(session: Session, player_id: str) -> list[OpponentRecord]:
    tallies: dict[str, list[int]] = {}
    for match in load_rated_matches(session):
        if match.winner == player_id:
            tallies.setdefault(match.loser, [0, 0])[0] += 1
        elif match.loser == player_id:
            tallies.setdefault(match.winner, [0, 0])[1] += 1
    player_ids = [key for key in tallies if not key.startswith(GUEST_PREFIX)]
    players = {}
    if player_ids:
        for player in session.execute(select(Player).where(Player.id.in_(player_ids))).scalars():
            players[player.id] = player
    records = []
    for key, (wins, losses) in tallies.items():
        player = players.get(key)
        if player is not None:
            records.append(OpponentRecord(player.display_name, player.slug, wins, losses))
        else:
            records.append(OpponentRecord(key.removeprefix(GUEST_PREFIX), None, wins, losses))
    records.sort(key=lambda r: (-(r.wins + r.losses), -r.wins, r.name.lower()))
    return records


def lobby_ratings(session: Session, names: Sequence[str]) -> dict[str, float]:
    ratings = replay(load_rated_matches(session))
    by_name = {}
    for name in names:
        player = player_for_name(session, name)
        key = player.id if player is not None else f"{GUEST_PREFIX}{normalize_player_name(name)}"
        by_name[name] = ratings.get(key, PlayerRating(key)).rating
    return by_name


def lobby_ratings_sync(names: Sequence[str]) -> dict[str, float]:
    with SessionLocal() as session:
        return lobby_ratings(session, names)


def load_rated_matches(session: Session) -> list[RatedMatch]:
    events = session.execute(
        select(PodDraftEvent.id, PodDraftEvent.event_time).where(PodDraftEvent.kind != "mock")
    ).all()
    played_at = dict(events)
    identities = _participant_identities(session)
    rows = session.execute(
        select(
            PodDraftMatch.event_id,
            PodDraftMatch.round,
            PodDraftMatch.pairing_index,
            PodDraftMatch.player_a_name,
            PodDraftMatch.player_b_name,
            PodDraftMatch.winner_name,
        ).where(PodDraftMatch.winner_name.is_not(None), PodDraftMatch.winner_name != SKIPPED_SENTINEL)
    ).all()
    matches = []
    for event_id, round_num, pairing_index, a_name, b_name, winner_name in rows:
        event_time = played_at.get(event_id)
        if event_time is None or BYE_NAME in (a_name, b_name):
            continue
        sides = _winner_and_loser(a_name, b_name, winner_name)
        if sides is None:
            continue
        winner_name, loser_name = sides
        event_identities = identities.get(event_id, {})
        matches.append(
            RatedMatch(
                played_at=event_time,
                event_id=event_id,
                round=round_num,
                pairing_index=pairing_index or 0,
                winner=_identity(event_identities, winner_name),
                loser=_identity(event_identities, loser_name),
            )
        )
    return matches


def _winner_and_loser(a_name: str, b_name: str, winner_name: str) -> tuple[str, str] | None:
    winner = normalize_player_name(winner_name)
    if winner == normalize_player_name(a_name):
        return a_name, b_name
    if winner == normalize_player_name(b_name):
        return b_name, a_name
    return None


def _participant_identities(session: Session) -> dict[str, dict[str, str]]:
    rows = session.execute(
        select(
            PodDraftParticipant.event_id,
            PodDraftParticipant.player_id,
            PodDraftParticipant.draftmancer_name,
            PodDraftParticipant.display_name,
        ).where(PodDraftParticipant.player_id.is_not(None))
    ).all()
    by_event: dict[str, dict[str, str]] = {}
    for event_id, player_id, draftmancer_name, display_name in rows:
        names = by_event.setdefault(event_id, {})
        for name in (draftmancer_name, display_name):
            if name:
                names.setdefault(normalize_player_name(name), player_id)
    return by_event


def _identity(event_identities: dict[str, str], name: str) -> str:
    normalized = normalize_player_name(name)
    return event_identities.get(normalized) or f"{GUEST_PREFIX}{normalized}"
