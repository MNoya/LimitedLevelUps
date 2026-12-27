import asyncio

import pytest

from bot.config import settings
from bot.services import pod_draft_manager, pod_event_settings
from bot.services.mock_lobby_card import (
    STATE_CANCELED,
    STATE_COMPLETE,
    STATE_DRAFTING,
    STATE_OPEN,
    STATE_OPENING,
)
from bot.services.pod_draft_manager import PodDraftManager


def test_pause_emits_and_sets_flag_when_drafting():
    mgr = _manager()
    mgr.drafting = True

    err = asyncio.run(mgr.pause_draft())

    assert err is None
    assert mgr.draft_paused is True
    assert mgr.sio.emitted == ["pauseDraft"]


def test_pause_rejected_when_not_drafting():
    mgr = _manager()

    err = asyncio.run(mgr.pause_draft())

    assert err is not None
    assert mgr.draft_paused is False
    assert mgr.sio.emitted == []


def test_pause_rejected_when_already_paused():
    mgr = _manager()
    mgr.drafting = True
    mgr.draft_paused = True

    err = asyncio.run(mgr.pause_draft())

    assert err is not None
    assert mgr.sio.emitted == []


def test_pause_rejected_when_disconnected():
    mgr = _manager()
    mgr.drafting = True
    mgr.sio.connected = False

    err = asyncio.run(mgr.pause_draft())

    assert err is not None
    assert mgr.sio.emitted == []


def test_resume_emits_and_clears_flag_when_paused():
    mgr = _manager()
    mgr.drafting = True
    mgr.draft_paused = True

    err = asyncio.run(mgr.resume_draft())

    assert err is None
    assert mgr.draft_paused is False
    assert mgr.sio.emitted == ["resumeDraft"]


def test_resume_rejected_when_not_paused():
    mgr = _manager()
    mgr.drafting = True

    err = asyncio.run(mgr.resume_draft())

    assert err is not None
    assert mgr.sio.emitted == []


def test_end_draft_swallowed_after_restart_stop():
    mgr = _manager()
    mgr.draft_cancelled = True

    asyncio.run(mgr._on_end_draft())

    assert mgr.draft_cancelled is False
    assert mgr.draft_complete is False


def test_pick_timer_sets_value_and_emits_pre_draft():
    mgr = _manager()

    err = asyncio.run(mgr.apply_pick_timer(45))

    assert err is None
    assert mgr.pick_timer == 45
    assert mgr.sio.emitted == ["setPickTimer"]


def test_pick_timer_rejected_once_drafting():
    mgr = _manager()
    mgr.drafting = True
    before = mgr.pick_timer

    err = asyncio.run(mgr.apply_pick_timer(45))

    assert err is not None
    assert mgr.pick_timer == before
    assert mgr.sio.emitted == []


def test_pick_timer_rejected_when_disconnected():
    mgr = _manager()
    mgr.sio.connected = False
    before = mgr.pick_timer

    err = asyncio.run(mgr.apply_pick_timer(45))

    assert err is not None
    assert mgr.pick_timer == before
    assert mgr.sio.emitted == []


def test_picks_per_pack_sets_value_and_emits_pre_draft():
    mgr = _manager()

    err = asyncio.run(mgr.apply_picks_per_pack(2))

    assert err is None
    assert mgr.picks_per_pack == 2
    assert mgr.sio.emitted == ["setPickedCardsPerRound"]


def test_picks_per_pack_rejected_once_drafting():
    mgr = _manager()
    mgr.drafting = True
    before = mgr.picks_per_pack

    err = asyncio.run(mgr.apply_picks_per_pack(2))

    assert err is not None
    assert mgr.picks_per_pack == before
    assert mgr.sio.emitted == []


def test_picks_per_pack_rejected_when_disconnected():
    mgr = _manager()
    mgr.sio.connected = False
    before = mgr.picks_per_pack

    err = asyncio.run(mgr.apply_picks_per_pack(2))

    assert err is not None
    assert mgr.picks_per_pack == before
    assert mgr.sio.emitted == []


def test_max_players_sets_value_pre_draft():
    mgr = _manager()

    err = asyncio.run(mgr.apply_max_players(10))

    assert err is None
    assert mgr.max_players == 10


def test_max_players_rejected_once_drafting():
    mgr = _manager()
    mgr.drafting = True
    before = mgr.max_players

    err = asyncio.run(mgr.apply_max_players(10))

    assert err is not None
    assert mgr.max_players == before


def test_max_players_rejected_below_current_occupancy():
    mgr = _manager()
    mgr.player_session_users = lambda: [{}] * 9
    before = mgr.max_players

    err = asyncio.run(mgr.apply_max_players(8))

    assert err is not None
    assert mgr.max_players == before


def test_await_ownership_returns_true_once_claim_marks_owner():
    mgr = _manager()
    mgr.is_owner = True
    mgr.ownership_ready.set()

    result = asyncio.run(mgr.await_ownership(timeout_s=1.0))

    assert result is True


def test_await_ownership_returns_false_when_claim_resolved_without_ownership():
    mgr = _manager()
    mgr.is_owner = False
    mgr.ownership_ready.set()

    result = asyncio.run(mgr.await_ownership(timeout_s=1.0))

    assert result is False


def test_abandoning_a_session_takes_its_lobby_card_and_link_down():
    mgr = _manager()
    card, link = _FakeCard(), _FakeCard()
    mgr.lobby_status_message, mgr.lobby_link_message = card, link

    asyncio.run(mgr.abandon_session())

    assert (mgr.abandoned, card.deleted, link.deleted, mgr.lobby_link_message) == (True, True, True, None)


def test_await_ownership_times_out_when_claim_never_resolves():
    mgr = _manager()

    result = asyncio.run(mgr.await_ownership(timeout_s=0.05))

    assert result is False


@pytest.mark.parametrize(
    "flags, expected",
    [
        ({}, STATE_OPENING),
        ({"is_owner": True}, STATE_OPEN),
        ({"drafting": True}, STATE_DRAFTING),
        ({"draft_complete": True}, STATE_COMPLETE),
        ({"canceled_by": "Finkel"}, STATE_CANCELED),
        ({"canceled_idle": True}, STATE_CANCELED),
    ],
    ids=["not-owner-yet", "owner", "drafting", "complete", "canceled", "closed-idle"],
)
def test_mock_card_state_withholds_open_until_the_bot_owns_the_lobby(flags, expected):
    mgr = _manager()
    for flag, value in flags.items():
        setattr(mgr, flag, value)

    assert mgr._mock_card_state() == expected


def test_idle_timer_rearms_on_arrival_but_not_on_rebroadcast_or_departure():
    async def scenario():
        mgr = _manager(kind="tournament")
        armed = []
        for roster in ((), (), ("Finkel",), ("Finkel",), ()):
            mgr.session_users = _session_users(*roster)
            mgr._note_lobby_activity()
            armed.append(mgr._idle_task)
        mgr._cancel_idle_timer()
        return armed

    opened, rebroadcast, joined, joined_rebroadcast, left = asyncio.run(scenario())

    assert opened is not None
    assert rebroadcast is opened
    assert joined is not opened
    assert joined_rebroadcast is joined
    assert left is joined


@pytest.mark.parametrize(
    "flags",
    [
        {"drafting": True},
        {"draft_complete": True},
        {"canceled_by": "Finkel"},
        {"canceled_idle": True},
        {"_self_destruct_declined": True},
    ],
    ids=["drafting", "complete", "canceled", "already-closed", "kept"],
)
def test_idle_timer_stays_disarmed_when_there_is_nothing_left_to_close(flags):
    async def scenario():
        mgr = _manager(kind="mock")
        for flag, value in flags.items():
            setattr(mgr, flag, value)
        mgr._note_lobby_activity()
        armed = mgr._idle_task
        mgr._cancel_idle_timer()
        return armed

    assert asyncio.run(scenario()) is None


def test_idle_timer_stays_disarmed_when_the_lobby_is_full():
    async def scenario():
        mgr = _manager(kind="tournament")
        mgr.session_users = _session_users(*[f"P{n}" for n in range(settings.pod_signal_fire_threshold)])
        mgr._note_lobby_activity()
        armed = mgr._idle_task
        mgr._cancel_idle_timer()
        return armed

    assert asyncio.run(scenario()) is None


def test_stalled_pod_offers_then_closes_once_both_windows_pass(monkeypatch):
    monkeypatch.setattr(settings, "pod_idle_offer_minutes", 0)
    monkeypatch.setattr(settings, "pod_self_destruct_grace_minutes", 0)
    closed = []

    async def fake_cancel(event_id, *, actor=None, idle=False):
        closed.append((event_id, actor, idle))

    monkeypatch.setattr(pod_draft_manager, "cancel_pod_event", fake_cancel)
    monkeypatch.setattr("bot.services.pod_launch.event_opener_sync", lambda event_id: None)

    async def scenario():
        mgr = _manager(kind="tournament")
        thread = _FakeThread()

        async def fetch():
            return thread

        mgr._fetch_thread = fetch
        mgr._note_lobby_activity()
        await asyncio.wait_for(mgr._idle_task, timeout=1)
        await asyncio.wait_for(mgr._self_destruct_task, timeout=1)
        return thread.sent

    sent = asyncio.run(scenario())

    assert len(sent) == 1
    assert closed == [("evt", None, True)]


def test_keeping_a_stalled_pod_stands_the_watch_down_for_good():
    async def scenario():
        mgr = _manager(kind="tournament")
        mgr.keep_pod("Finkel")
        applies = mgr._idle_watch_applies()
        mgr.session_users = _session_users("Finkel")
        mgr._note_lobby_activity()
        return applies, mgr._idle_task, mgr._self_destruct_declined

    applies, idle_task, declined = asyncio.run(scenario())

    assert declined is True
    assert applies is False
    assert idle_task is None


def _manager(kind: str = "tournament") -> PodDraftManager:
    mgr = PodDraftManager(object(), "evt", "sid", 123, "SOS", 8, kind=kind)
    mgr.sio = _FakeSio()
    return mgr


def _session_users(*names: str) -> list[dict]:
    return [{"userID": name, "userName": name} for name in names]


class _FakeThread:
    def __init__(self) -> None:
        self.sent: list[dict] = []

    async def send(self, **kwargs) -> object:
        self.sent.append(kwargs)
        return object()


class _FakeSio:
    def __init__(self, connected: bool = True) -> None:
        self.connected = connected
        self.emitted: list[str] = []

    async def emit(self, event: str, *args, **kwargs) -> None:
        self.emitted.append(event)

    async def disconnect(self) -> None:
        self.connected = False


class _FakeCard:
    def __init__(self) -> None:
        self.deleted = False

    async def delete(self) -> None:
        self.deleted = True


def test_packs_per_player_sets_value_and_emits_pre_draft():
    mgr = _manager()

    err = asyncio.run(mgr.apply_packs_per_player(4))

    assert err is None
    assert mgr.packs_per_player == 4
    assert mgr.sio.emitted == ["boostersPerPlayer"]


def test_packs_per_player_rejected_once_drafting():
    mgr = _manager()
    mgr.drafting = True

    err = asyncio.run(mgr.apply_packs_per_player(4))

    assert err is not None
    assert mgr.packs_per_player is None
    assert mgr.sio.emitted == []


def test_cards_per_pack_sets_value_and_emits_on_a_cube():
    mgr = _manager()
    mgr.set_code = "PEASANT"

    err = asyncio.run(mgr.apply_cards_per_pack(12))

    assert err is None
    assert mgr.cards_per_pack == 12
    assert mgr.sio.emitted == ["cardsPerBooster"]


def test_cards_per_pack_refused_on_a_set_draft():
    mgr = _manager()

    err = asyncio.run(mgr.apply_cards_per_pack(12))

    assert err is not None
    assert mgr.cards_per_pack is None
    assert mgr.sio.emitted == []


def test_pack_shape_emitted_only_for_the_values_a_pod_set():
    mgr = _manager()
    mgr.packs_per_player = 4

    asyncio.run(mgr._emit_pack_shape())

    assert mgr.sio.emitted == ["boostersPerPlayer"]


def test_switching_to_a_set_drops_a_cards_per_pack_carried_from_a_cube(monkeypatch):
    mgr = _manager()
    mgr.set_code = "PEASANT"
    asyncio.run(mgr.apply_cards_per_pack(12))
    monkeypatch.setattr(pod_draft_manager, "_persist_format", lambda event_id, code: mgr.event_name)
    monkeypatch.setattr(pod_event_settings, "clear_sync", lambda event_id, setting: None)
    monkeypatch.setattr(PodDraftManager, "refresh_lobby_now", _noop)

    asyncio.run(mgr.apply_format("SOS"))

    assert mgr.cards_per_pack is None


async def _noop(*_args, **_kwargs) -> None:
    return None


def test_disconnect_ignored_before_the_draft_starts():
    mgr = _manager()

    asyncio.run(mgr._on_user_disconnected({"disconnectedUsers": {"u1": {"userName": "Finkel"}}}))

    assert mgr.disconnected_names == []


def test_disconnect_names_the_players_still_missing(monkeypatch):
    mgr = _drafting_manager(monkeypatch)

    asyncio.run(mgr._on_user_disconnected(
        {"disconnectedUsers": {"u1": {"userName": "Finkel"}, "u2": {"userName": "LSV"}}}))

    assert mgr.disconnected_names == ["Finkel", "LSV"]


def test_a_seat_already_given_to_a_bot_is_not_waited_on_again(monkeypatch):
    mgr = _drafting_manager(monkeypatch)
    mgr.bot_filled_names = {"Finkel"}

    asyncio.run(mgr._on_user_disconnected(
        {"disconnectedUsers": {"u1": {"userName": "Finkel"}, "u2": {"userName": "LSV"}}}))

    assert mgr.disconnected_names == ["LSV"]


def test_replacing_the_missing_seats_emits_and_records_them(monkeypatch):
    mgr = _drafting_manager(monkeypatch)
    mgr.disconnected_users = {"u1": "Finkel"}

    err = asyncio.run(mgr.replace_disconnected_with_bots())

    assert err is None
    assert mgr.sio.emitted == ["removePlayer"]
    assert mgr.bot_filled_names == {"Finkel"}


def test_replacing_refused_when_nobody_is_missing(monkeypatch):
    mgr = _drafting_manager(monkeypatch)

    err = asyncio.run(mgr.replace_disconnected_with_bots())

    assert err is not None
    assert mgr.sio.emitted == []


def _drafting_manager(monkeypatch) -> PodDraftManager:
    """A manager mid-draft with the thread posting stubbed out, so a test reads the decisions only."""
    mgr = _manager()
    mgr.drafting = True
    monkeypatch.setattr(PodDraftManager, "_open_disconnect_watch", _noop)
    monkeypatch.setattr(PodDraftManager, "_refresh_disconnect_watch", _noop)
    monkeypatch.setattr(PodDraftManager, "end_disconnect_stall", _noop)
    return mgr


@pytest.mark.parametrize("max_players,expected", [(6, 6), (8, 8), (10, 8)])
def test_a_capped_table_is_full_at_its_own_cap(max_players, expected):
    mgr = _manager()
    mgr.max_players = max_players

    assert mgr._lobby_full_count == expected
