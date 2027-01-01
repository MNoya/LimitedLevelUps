import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone

import pytest

from bot.services import pod_rally
from bot.services.pod_active import ACTIVE_POD_MANAGERS, ACTIVE_TABLE_VIEWS
from bot.services.pod_launch import JoinableSignal
from bot.services.pod_rally import (
    KIND_GATHERING,
    KIND_LOBBY,
    KIND_STARTED,
    KIND_TABLE,
    RallyTarget,
    forming_table_targets,
    live_lobby_targets,
    lobby_is_full,
    resolve_target,
)
from bot.services.pod_signals import KIND_POLL


GUILD_ID = "775371722065051658"


@dataclass
class FakeManager:
    event_name: str
    thread_id: int
    session_id: str
    seated: int
    kind: str = "tournament"
    drafting: bool = False
    draft_complete: bool = False
    event_id: str = "event"
    set_code: str = "MSH"
    on_the_way: int = 0

    async def confirmed_on_the_way(self) -> int:
        return self.on_the_way

    def player_session_users(self) -> list[dict]:
        return [{"userID": f"u{i}"} for i in range(self.seated)]


@dataclass
class FakeClaimMessage:
    jump_url: str = "https://discord.com/channels/g/c/m"


@dataclass
class FakeTableView:
    table_name: str
    claims: dict[int, str]
    materialized: bool = False
    superseded: bool = False
    claim_message: FakeClaimMessage | None = field(default_factory=FakeClaimMessage)
    format_code: str | None = None


def claims(count: int) -> dict[int, str]:
    return {index: f"player{index}" for index in range(count)}


@pytest.fixture
def registry():
    ACTIVE_POD_MANAGERS.clear()
    yield ACTIVE_POD_MANAGERS
    ACTIVE_POD_MANAGERS.clear()


@pytest.fixture
def tables():
    ACTIVE_TABLE_VIEWS.clear()
    yield ACTIVE_TABLE_VIEWS
    ACTIVE_TABLE_VIEWS.clear()


@pytest.fixture
def no_gathering(monkeypatch):
    monkeypatch.setattr(pod_rally, "gathering_targets_sync", lambda guild_id: [])


@pytest.mark.parametrize("seated,expected", [
    (0, False),
    (7, False),
    (8, True),
    (9, True),
])
def test_lobby_is_full_at_the_target_and_above(seated, expected):
    target = RallyTarget(KIND_LOBBY, "Late Pod", "url", seated=seated, session_id="s")

    assert lobby_is_full(target) is expected


def test_a_running_draft_is_never_reported_as_a_full_lobby():
    target = RallyTarget(KIND_STARTED, "Late Pod", "url", seated=8)

    assert lobby_is_full(target) is False


def test_live_lobby_targets_leads_with_the_pod_closest_to_a_full_table(registry):
    registry["a"] = FakeManager("Early Pod", 1, "sess-a", seated=4)
    registry["b"] = FakeManager("Late Pod", 2, "sess-b", seated=7)

    targets = live_lobby_targets(GUILD_ID)

    assert [target.name for target in targets] == ["Late Pod", "Early Pod"]


def test_live_lobby_targets_sinks_a_full_lobby_below_one_still_short(registry):
    registry["a"] = FakeManager("Full Pod", 1, "sess-a", seated=8)
    registry["b"] = FakeManager("Short Pod", 2, "sess-b", seated=6)

    targets = live_lobby_targets(GUILD_ID)

    assert [target.name for target in targets] == ["Short Pod", "Full Pod"]


def test_live_lobby_targets_sinks_a_running_draft_below_every_open_lobby(registry):
    registry["a"] = FakeManager("Running Pod", 1, "sess-a", seated=8, drafting=True)
    registry["b"] = FakeManager("Open Pod", 2, "sess-b", seated=3)

    targets = live_lobby_targets(GUILD_ID)

    assert [(target.name, target.kind) for target in targets] == [
        ("Open Pod", KIND_LOBBY), ("Running Pod", KIND_STARTED),
    ]


def test_live_lobby_targets_drops_mocks_and_completed_drafts(registry):
    registry["a"] = FakeManager("Mock Draft", 1, "sess-a", seated=5, kind="mock")
    registry["b"] = FakeManager("Done Pod", 2, "sess-b", seated=8, draft_complete=True)
    registry["c"] = FakeManager("Open Pod", 3, "sess-c", seated=5)

    targets = live_lobby_targets(GUILD_ID)

    assert [target.name for target in targets] == ["Open Pod"]


def test_live_lobby_targets_carries_the_session_id_only_for_joinable_lobbies(registry):
    registry["a"] = FakeManager("Open Pod", 1, "sess-a", seated=5)
    registry["b"] = FakeManager("Running Pod", 2, "sess-b", seated=8, drafting=True)

    by_name = {target.name: target for target in live_lobby_targets(GUILD_ID)}

    assert by_name["Open Pod"].session_id == "sess-a"
    assert by_name["Running Pod"].session_id is None


def test_forming_table_targets_leads_with_the_table_closest_to_firing(tables):
    tables["a"] = FakeTableView("Early Pod - Table 2", claims(1))
    tables["b"] = FakeTableView("Late Pod - Table 2", claims(3))

    targets = forming_table_targets()

    assert [target.name for target in targets] == ["Late Pod - Table 2", "Early Pod - Table 2"]


def test_forming_table_targets_drops_tables_that_can_no_longer_be_joined(tables):
    tables["a"] = FakeTableView("Fired Table", claims(4), materialized=True)
    tables["b"] = FakeTableView("Replaced Table", claims(2), superseded=True)
    tables["c"] = FakeTableView("Unposted Table", claims(2), claim_message=None)
    tables["d"] = FakeTableView("Open Table", claims(2))

    targets = forming_table_targets()

    assert [target.name for target in targets] == ["Open Table"]


def test_a_full_lobby_does_not_hide_a_second_table_still_gathering(registry, tables, no_gathering):
    registry["a"] = FakeManager("Full Pod", 1, "sess-a", seated=8)
    tables["a"] = FakeTableView("Full Pod - Table 2", claims(2))

    target = asyncio.run(resolve_target(GUILD_ID))

    assert (target.kind, target.name) == (KIND_TABLE, "Full Pod - Table 2")


def test_a_running_draft_does_not_hide_a_pod_gathering_for_later(registry, tables, monkeypatch):
    registry["a"] = FakeManager("Running Pod", 1, "sess-a", seated=8, drafting=True)
    later = RallyTarget(KIND_GATHERING, "Late Pod", "url", yes=3)
    monkeypatch.setattr(pod_rally, "gathering_targets_sync", lambda guild_id: [later])

    target = asyncio.run(resolve_target(GUILD_ID))

    assert target is later


@pytest.mark.parametrize("players, asks_for_more", [(1, False), (2, True)])
def test_a_queue_asks_for_more_players_once_someone_joins_its_opener(players, asks_for_more):
    queue = RallyTarget(pod_rally.KIND_QUEUE_SIGNAL, "FRA Pod Draft Queue", "url", yes=players)

    assert ("more player" in pod_rally.build_rally_line(queue)) is asks_for_more


def test_a_lobby_waiting_on_its_confirmed_players_is_not_short(registry, tables, no_gathering):
    registry["a"] = FakeManager("TRK Table 1", 1, "sess-a", seated=6, on_the_way=2)
    registry["b"] = FakeManager("TRK Table 2", 2, "sess-b", seated=5, on_the_way=2)

    target = asyncio.run(resolve_target(GUILD_ID))

    assert target.name == "TRK Table 2"
    assert "needs **1 more player**" in pod_rally.build_rally_line(target)


def test_a_lobby_with_seats_left_outranks_a_second_table(registry, tables, no_gathering):
    registry["a"] = FakeManager("Open Pod", 1, "sess-a", seated=5)
    tables["a"] = FakeTableView("Other Pod - Table 2", claims(3))

    target = asyncio.run(resolve_target(GUILD_ID))

    assert (target.kind, target.name) == (KIND_LOBBY, "Open Pod")


def test_a_full_lobby_is_still_reported_when_nothing_else_is_recruiting(registry, tables, no_gathering):
    registry["a"] = FakeManager("Full Pod", 1, "sess-a", seated=8)

    target = asyncio.run(resolve_target(GUILD_ID))

    assert lobby_is_full(target) is True


@pytest.mark.parametrize("note,expected", [
    ("DOM free tonight?", ["DOM"]),
    ("dom free tonight?", ["DOM"]),
    ("any peasant enjoyers?", ["PEASANT"]),
    ("anyone free tonight?", []),
    ("one more for peasant?", ["PEASANT"]),
    ("DOM or dom", ["DOM"]),
    ("free tonight?", []),
    ("", []),
])
def test_set_keywords_read_every_format_named_in_order(note, expected):
    assert pod_rally.set_keywords(note) == expected


@pytest.mark.parametrize("dom_yes,msh_yes,expected", [
    (4, 1, "DOM Late Pod"),
    (1, 4, "MSH Late Pod"),
    (9, 5, "MSH Late Pod"),
    (8, 5, "MSH Late Pod"),
])
def test_gathering_targets_lead_with_the_pod_that_still_needs_players(dom_yes, msh_yes, expected, monkeypatch):
    start = datetime(2026, 8, 6, 21, 0, tzinfo=timezone.utc)
    msh = RallyTarget(KIND_GATHERING, "MSH Late Pod", "url", yes=msh_yes, event_time=start, set_code="MSH")
    dom = RallyTarget(KIND_GATHERING, "DOM Late Pod", "url", yes=dom_yes, event_time=start, set_code="DOM")
    monkeypatch.setattr(pod_rally, "_pending_pod_targets_sync", lambda guild_id, now: [msh, dom])
    monkeypatch.setattr(pod_rally.pod_launch, "joinable_signals_sync", lambda guild_id, now: [])

    targets = pod_rally.gathering_targets_sync(GUILD_ID)

    assert targets[0].name == expected


@pytest.mark.parametrize("slot_code, expected", [("TRK", "TRK Early ALC Practice"), ("DOM", "DOM Aug 6 Late Pod")])
def test_an_empty_slot_never_hides_the_pod_of_its_format_at_the_same_time(slot_code, expected, monkeypatch):
    start = datetime(2026, 8, 7, 1, 0, tzinfo=timezone.utc)
    pod = RallyTarget(KIND_GATHERING, "TRK Early ALC Practice", "url", yes=14, event_time=start, set_code="TRK")
    slot = JoinableSignal(KIND_POLL, "70", "9001", start, 0, slot_code)
    monkeypatch.setattr(pod_rally, "_pending_pod_targets_sync", lambda guild_id, now: [pod])
    monkeypatch.setattr(pod_rally.pod_launch, "joinable_signals_sync", lambda guild_id, now: [slot])

    targets = pod_rally.gathering_targets_sync(GUILD_ID)

    assert targets[0].name == expected


def test_a_named_set_picks_its_pod_over_a_more_recruitable_one(registry, tables, monkeypatch):
    msh = RallyTarget(KIND_GATHERING, "MSH Late Pod", "url", yes=6, event_time=None, set_code="MSH")
    dom = RallyTarget(KIND_GATHERING, "DOM Late Pod", "url", yes=2, event_time=None, set_code="DOM")
    monkeypatch.setattr(pod_rally, "gathering_targets_sync", lambda guild_id: [msh, dom])

    assert asyncio.run(resolve_target(GUILD_ID, ["DOM"])) is dom
    assert asyncio.run(resolve_target(GUILD_ID)) is msh


def test_cube_asks_for_whichever_cube_the_day_is_running(registry, tables, monkeypatch):
    msh = RallyTarget(KIND_GATHERING, "MSH Late Pod", "url", yes=6, set_code="MSH")
    peasant = RallyTarget(KIND_GATHERING, "Peasant Cube Late Pod", "url", yes=2, set_code="PEASANT")
    monkeypatch.setattr(pod_rally, "gathering_targets_sync", lambda guild_id: [msh, peasant])

    assert asyncio.run(resolve_target(GUILD_ID, ["CUBE"])) is peasant


def test_a_named_set_with_no_pod_falls_back_to_whatever_is_live(registry, tables, monkeypatch):
    msh = RallyTarget(KIND_GATHERING, "MSH Late Pod", "url", yes=6, set_code="MSH")
    monkeypatch.setattr(pod_rally, "gathering_targets_sync", lambda guild_id: [msh])

    assert asyncio.run(resolve_target(GUILD_ID, ["DOM"])) is msh


def test_a_named_set_picks_its_lobby_over_a_second_table(registry, tables, no_gathering):
    registry["a"] = FakeManager("MSH Late Pod", 1, "sess-a", seated=6, set_code="MSH")
    registry["b"] = FakeManager("DOM Late Pod", 2, "sess-b", seated=3, set_code="DOM")
    tables["a"] = FakeTableView("MSH Late Pod - Table 2", claims(3))

    target = asyncio.run(resolve_target(GUILD_ID, ["DOM"]))

    assert (target.kind, target.name) == (KIND_LOBBY, "DOM Late Pod")


def test_a_second_table_inherits_the_set_of_the_pod_it_split_off(registry, tables):
    registry["a"] = FakeManager("DOM Late Pod", 1, "sess-a", seated=8, set_code="DOM")
    tables["a"] = FakeTableView("DOM Late Pod - Table 2", claims(2))
    tables["b"] = FakeTableView("MSH Table", claims(1), format_code="msh")

    by_name = {target.name: target for target in forming_table_targets()}

    assert by_name["DOM Late Pod - Table 2"].set_code == "DOM"
    assert by_name["MSH Table"].set_code == "MSH"
