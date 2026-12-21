import json

import pytest
from sqlalchemy import select

from bot.models import TrackerCollection, TrackerSetEconomy
from bot.scripts.sync_arena_collection import ArenaWatcher
from bot.services.arena_collection import ArenaCard, ArenaSnapshot
from bot.services.arena_log import ArenaLogFacts, read_log_facts
from bot.services.arena_upload import GOLDEN_PACK_COLLATION, sync_payload, tracker_state
from bot.services.tracker_arena_sync import create_sync_key, revoke_sync_key, save_arena_sync, user_id_for_key

USER_ID = "00000000-0000-4000-8000-0000000000aa"
TRK_PACK = 100064
LOG_FACTS = ArenaLogFacts(set_by_collation={TRK_PACK: "TRK"}, unlocked_by_track={"BattlePass_TRK": False})


def test_first_sync_replaces_saved_cards_and_later_ones_send_only_changes(session):
    session.add(TrackerCollection(user_id=USER_ID, set_code="TRK", card_name="Typed By Hand", owned=2))
    session.commit()
    first = _state({1: 1, 2: 4})
    second = _state({1: 2, 2: 4})

    save_arena_sync(session, USER_ID, _body(first, sent=None))
    later_payload = sync_payload(second, first, scryfall_sets={})
    save_arena_sync(session, USER_ID, json.dumps(later_payload).encode())

    assert later_payload["cards"] == [("TRK", "The Holodeck", 2)]
    rows = session.execute(select(TrackerCollection).where(TrackerCollection.user_id == USER_ID)).scalars()
    assert {row.card_name: row.owned for row in rows} == {"The Holodeck": 2, "Hull Breach": 4}


def test_packs_follow_arena_while_typed_numbers_survive(session):
    session.add(TrackerSetEconomy(user_id=USER_ID, set_code="TRK", packs_owned=73, ranked_season_packs=12))
    session.add(TrackerSetEconomy(user_id=USER_ID, set_code="FRA", packs_owned=116, golden_packs=4, mastery_level=18))
    session.commit()

    save_arena_sync(session, USER_ID, _body(_state({1: 1}), sent=None))

    session.expire_all()
    trk = session.get(TrackerSetEconomy, (USER_ID, "TRK"))
    fra = session.get(TrackerSetEconomy, (USER_ID, "FRA"))
    assert (trk.packs_owned, trk.golden_packs, trk.mastery_level, trk.ranked_season_packs) == (76, 4, 48, 12)
    assert (fra.packs_owned, fra.golden_packs, fra.mastery_level) == (0, 0, 18)


def test_only_the_latest_key_signs_in_and_revoking_ends_it(session):
    replaced = create_sync_key(session, USER_ID)["key"]
    current = create_sync_key(session, USER_ID)["key"]

    assert user_id_for_key(session, replaced) is None
    assert user_id_for_key(session, current) == USER_ID

    revoke_sync_key(session, USER_ID)

    assert user_id_for_key(session, current) is None


def test_packs_stay_as_saved_until_the_log_names_their_set():
    state = tracker_state(_cards(), _snapshot({1: 1}), ArenaLogFacts(set_by_collation={}, unlocked_by_track={}))

    assert state.inputs_by_set is None


@pytest.mark.parametrize("tier, unlocked", [("basic", False), ("premium", True)])
def test_pass_is_unlocked_once_a_paid_tier_is_rewarded(tmp_path, tier, unlocked):
    log = tmp_path / "Player.log"
    log.write_text(
        '[UnityCrossThreadLogger]==> GraphGetGraphState {"id":"a-1","request":"{\\"GraphId\\":\\"BattlePass_TRK\\"}"}\n'
        "<== GraphGetGraphState(a-1)\n"
        f'{{"NodeStates":{{"Level_1_Reward":{{"TierRewardNodeState":{{"CurrentTiers":["{tier}"]}}}}}}}}\n'
    )

    facts = read_log_facts(log)

    assert facts.unlocked_by_track == {"BattlePass_TRK": unlocked}


def test_watcher_sends_nothing_while_the_collection_is_unchanged(monkeypatch):
    readings = [_state({1: 1}), _state({1: 1}), _state({1: 3}), _state({1: 3}), None]
    uploader = _RecordingUploader()
    monkeypatch.setattr(ArenaWatcher, "_read_state", lambda self: readings.pop(0))
    monkeypatch.setattr("bot.scripts.sync_arena_collection.arena_is_running", lambda: False)
    monkeypatch.setattr("bot.scripts.sync_arena_collection.time.sleep", lambda seconds: None)

    ArenaWatcher(uploader).run()

    assert [state.entries[0].owned for state in uploader.sent] == [1, 3]


class _RecordingUploader:
    def __init__(self):
        self.sent = []

    def has_changes(self, state):
        return not self.sent or self.sent[-1] != state

    def send(self, state):
        self.sent.append(state)
        return 1


def _body(state, sent):
    return json.dumps(sync_payload(state, sent, scryfall_sets={})).encode()


def _state(copies_by_grp_id):
    return tracker_state(_cards(), _snapshot(copies_by_grp_id), LOG_FACTS)


def _cards():
    return {
        1: ArenaCard(set_code="TRK", name="The Holodeck", collector_number="265", rarity="rare", color="C"),
        2: ArenaCard(set_code="SDS", name="Hull Breach", collector_number="18", rarity="common", color="U"),
    }


def _snapshot(copies_by_grp_id):
    return ArenaSnapshot(
        copies_by_grp_id=copies_by_grp_id,
        packs_by_collation={TRK_PACK: 76, GOLDEN_PACK_COLLATION: 4},
        gold=648_950,
        gems=128_280,
        vault_progress=39.8,
        wildcards={"common": 1, "uncommon": 1, "rare": 1, "mythic": 1},
        mastery_track="BattlePass_TRK",
        mastery_level=48,
        arena_build="build",
    )
