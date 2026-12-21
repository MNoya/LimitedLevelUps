from dataclasses import dataclass

import requests

from bot.services.arena_collection import ArenaCard, ArenaSnapshot, CollectionEntry, collection_entries, set_progress
from bot.services.arena_log import ArenaLogFacts
from bot.services.tracker_arena_sync import SetInputs

GOLDEN_PACK_COLLATION = 900980


@dataclass(frozen=True)
class TrackerState:
    entries: list[CollectionEntry]
    gold: int
    gems: int
    vault_progress: float
    wildcards: dict[str, int]
    inputs_by_set: dict[str, SetInputs] | None
    arena_build: str


class KeyRejected(Exception):
    pass


def tracker_state(cards: dict[int, ArenaCard], snapshot: ArenaSnapshot, log_facts: ArenaLogFacts) -> TrackerState:
    return TrackerState(
        entries=collection_entries(cards, snapshot.copies_by_grp_id),
        gold=snapshot.gold,
        gems=snapshot.gems,
        vault_progress=snapshot.vault_progress,
        wildcards=snapshot.wildcards,
        inputs_by_set=_inputs_by_set(snapshot, log_facts),
        arena_build=snapshot.arena_build,
    )


class ArenaUploader:
    def __init__(self, server: str, key: str):
        self._url = f"{server.rstrip('/')}/tracker/arena-sync"
        self._key = key
        self._sent: TrackerState | None = None
        self._scryfall_sets: dict[str, dict] | None = None

    def has_changes(self, state: TrackerState) -> bool:
        return state != self._sent

    def send(self, state: TrackerState) -> int:
        if self._scryfall_sets is None:
            self._scryfall_sets = _fetch_scryfall_sets()
        response = requests.post(
            self._url,
            json=sync_payload(state, self._sent, self._scryfall_sets),
            headers={"Authorization": f"Bearer {self._key}"},
            timeout=60,
        )
        if response.status_code == 401:
            raise KeyRejected("The tracker does not know this sync key")
        response.raise_for_status()
        self._sent = state
        return response.json()["changed"]


def sync_payload(state: TrackerState, sent: TrackerState | None, scryfall_sets: dict[str, dict]) -> dict:
    already_sent = set(sent.entries) if sent else set()
    inputs = state.inputs_by_set
    return {
        "is_full": sent is None,
        "cards": [
            (entry.set_code, entry.card_name, entry.owned) for entry in state.entries if entry not in already_sent
        ],
        "cards_owned": sum(entry.owned > 0 for entry in state.entries),
        "gold": state.gold,
        "gems": state.gems,
        "vault_progress": state.vault_progress,
        "wildcards": state.wildcards,
        "inputs_by_set": None if inputs is None else {code: values.model_dump() for code, values in inputs.items()},
        "arena_build": state.arena_build,
        "sets": _set_summaries(state.entries, scryfall_sets),
    }


def _inputs_by_set(snapshot: ArenaSnapshot, log_facts: ArenaLogFacts) -> dict[str, SetInputs] | None:
    inputs_by_set: dict[str, SetInputs] = {}
    for collation_id, count in snapshot.packs_by_collation.items():
        if collation_id == GOLDEN_PACK_COLLATION:
            continue
        set_code = log_facts.set_by_collation.get(collation_id)
        if set_code is None:
            return None
        inputs_by_set[set_code] = SetInputs(packs_owned=count)
    if snapshot.mastery_track:
        current_set = snapshot.mastery_track.removeprefix("BattlePass_")
        inputs_by_set[current_set] = inputs_by_set.get(current_set, SetInputs()).model_copy(
            update={
                "golden_packs": snapshot.packs_by_collation.get(GOLDEN_PACK_COLLATION, 0),
                "mastery_level": snapshot.mastery_level,
                "pass_unlocked": log_facts.unlocked_by_track.get(snapshot.mastery_track),
            }
        )
    return inputs_by_set


def _set_summaries(entries: list[CollectionEntry], scryfall_sets: dict[str, dict]) -> list[dict]:
    summaries = []
    for code, progress in set_progress(entries).items():
        scryfall_set = scryfall_sets.get(code, {})
        summaries.append(
            {
                "code": code,
                "name": scryfall_set.get("name", code),
                "released_at": scryfall_set.get("released_at"),
                **progress,
            }
        )
    return summaries


def _fetch_scryfall_sets() -> dict[str, dict]:
    response = requests.get(
        "https://api.scryfall.com/sets",
        headers={"User-Agent": "LimitedLevelUps/1.0", "Accept": "application/json"},
        timeout=30,
    )
    response.raise_for_status()
    return {row["code"].upper(): row for row in response.json()["data"]}
