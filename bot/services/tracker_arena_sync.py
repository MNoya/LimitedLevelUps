import hashlib
import secrets
from itertools import batched
from typing import Annotated, Literal

from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select, text, tuple_, update
from sqlalchemy.dialects.postgresql import insert as upsert
from sqlalchemy.orm import Session

from bot.models import TrackerCollection, TrackerCollectionSync, TrackerSetEconomy, TrackerSyncKey

SetCode = Annotated[str, Field(pattern=r"^[A-Z0-9]{2,8}$")]
Count = Annotated[int, Field(ge=0, le=32_000)]
Rarity = Literal["common", "uncommon", "rare", "mythic"]
Color = Literal["W", "U", "B", "R", "G", "M", "C"]
CardKey = tuple[str, str]


class SetInputs(BaseModel):
    packs_owned: Count = 0
    golden_packs: Count = 0
    mastery_level: Count | None = None
    pass_unlocked: bool | None = None


class Tally(BaseModel):
    cards: Count
    held: Count
    copies: Annotated[int, Field(ge=0)]


class SetProgress(BaseModel):
    code: SetCode
    name: Annotated[str, Field(max_length=200)]
    released_at: Annotated[str, Field(max_length=10)] | None
    rarities: dict[Rarity, Tally]
    colors: dict[Color, Tally]


class ArenaSyncPayload(BaseModel):
    is_full: bool
    cards: Annotated[
        list[tuple[SetCode, Annotated[str, Field(max_length=200)], Annotated[int, Field(ge=0, le=4)]]],
        Field(max_length=100_000),
    ]
    cards_owned: Annotated[int, Field(ge=0)]
    gold: Annotated[int, Field(ge=0)]
    gems: Annotated[int, Field(ge=0)]
    vault_progress: Annotated[float, Field(ge=0)]
    wildcards: dict[Rarity, Annotated[int, Field(ge=0)]]
    inputs_by_set: dict[SetCode, SetInputs] | None
    arena_build: Annotated[str, Field(max_length=200)]
    sets: Annotated[list[SetProgress], Field(max_length=2_000)]


def create_sync_key(session: Session, user_id: str) -> dict:
    key = f"llu_{secrets.token_urlsafe(32)}"
    fresh = {"key_hash": _key_hash(key), "created_at": func.now(), "last_used_at": None}
    session.execute(
        upsert(TrackerSyncKey)
        .values(user_id=user_id, **fresh)
        .on_conflict_do_update(index_elements=["user_id"], set_=fresh)
    )
    session.commit()
    return {"key": key, **sync_key_status(session, user_id)}


def revoke_sync_key(session: Session, user_id: str) -> dict:
    session.execute(delete(TrackerSyncKey).where(TrackerSyncKey.user_id == user_id))
    session.commit()
    return sync_key_status(session, user_id)


def sync_key_status(session: Session, user_id: str) -> dict:
    created_at = session.scalar(select(TrackerSyncKey.created_at).where(TrackerSyncKey.user_id == user_id))
    return {"created_at": created_at.isoformat() if created_at else None}


def user_id_for_discord(session: Session, discord_id: str) -> str | None:
    user_id = session.scalar(
        text("SELECT user_id FROM auth.identities WHERE provider = 'discord' AND provider_id = :discord_id"),
        {"discord_id": discord_id},
    )
    return str(user_id) if user_id else None


def user_id_for_key(session: Session, key: str) -> str | None:
    user_id = session.scalar(select(TrackerSyncKey.user_id).where(TrackerSyncKey.key_hash == _key_hash(key)))
    return str(user_id) if user_id else None


def save_arena_sync(session: Session, user_id: str, body: bytes) -> dict:
    payload = ArenaSyncPayload.model_validate_json(body)
    changed = _save_collection(session, user_id, payload)
    if payload.inputs_by_set is not None:
        _save_set_inputs(session, user_id, payload.inputs_by_set)
    _save_summary(session, user_id, payload)
    session.execute(update(TrackerSyncKey).where(TrackerSyncKey.user_id == user_id).values(last_used_at=func.now()))
    session.commit()
    return {"changed": changed}


def _key_hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def _save_collection(session: Session, user_id: str, payload: ArenaSyncPayload) -> int:
    owned = {(set_code, card_name): count for set_code, card_name, count in payload.cards}
    if payload.is_full:
        saved = _saved_owned(session, user_id)
        _remove_cards(session, user_id, saved.keys() - owned.keys())
        owned = {card: count for card, count in owned.items() if saved.get(card) != count}
    rows_per_statement = 1_000
    rows = [
        {"user_id": user_id, "set_code": set_code, "card_name": card_name, "owned": count}
        for (set_code, card_name), count in owned.items()
    ]
    for batch in batched(rows, rows_per_statement):
        statement = upsert(TrackerCollection).values(list(batch))
        session.execute(
            statement.on_conflict_do_update(
                index_elements=["user_id", "set_code", "card_name"],
                set_={"owned": statement.excluded.owned, "updated_at": statement.excluded.updated_at},
            )
        )
    return len(owned)


def _saved_owned(session: Session, user_id: str) -> dict[CardKey, int]:
    rows = session.execute(
        select(TrackerCollection.set_code, TrackerCollection.card_name, TrackerCollection.owned).where(
            TrackerCollection.user_id == user_id
        )
    )
    return {(row.set_code, row.card_name): row.owned for row in rows}


def _remove_cards(session: Session, user_id: str, cards: set[CardKey]) -> None:
    if not cards:
        return
    session.execute(
        delete(TrackerCollection).where(
            TrackerCollection.user_id == user_id,
            tuple_(TrackerCollection.set_code, TrackerCollection.card_name).in_(cards),
        )
    )


def _save_set_inputs(session: Session, user_id: str, inputs_by_set: dict[str, SetInputs]) -> None:
    session.execute(
        update(TrackerSetEconomy)
        .where(TrackerSetEconomy.user_id == user_id, TrackerSetEconomy.set_code.not_in(inputs_by_set))
        .values(packs_owned=0, golden_packs=0)
    )
    for set_code, inputs in inputs_by_set.items():
        values = inputs.model_dump(exclude_none=True)
        session.execute(
            upsert(TrackerSetEconomy)
            .values(user_id=user_id, set_code=set_code, **values)
            .on_conflict_do_update(index_elements=["user_id", "set_code"], set_=values)
        )


def _save_summary(session: Session, user_id: str, payload: ArenaSyncPayload) -> None:
    values = {
        "synced_at": func.now(),
        "cards_owned": payload.cards_owned,
        "gold": payload.gold,
        "gems": payload.gems,
        "vault_progress": payload.vault_progress,
        "wildcards": payload.wildcards,
        "arena_build": payload.arena_build,
        "sets": [progress.model_dump() for progress in payload.sets],
    }
    session.execute(
        upsert(TrackerCollectionSync)
        .values(user_id=user_id, **values)
        .on_conflict_do_update(index_elements=["user_id"], set_=values)
    )
