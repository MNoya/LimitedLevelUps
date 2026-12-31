import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from bot import discord_helpers
from bot.models import Player, PodDraftEvent, PodSignal, PodSignalMember
from bot.services import pod_active, pod_join_button, pod_seat_list, pod_signals, pod_sub_call
from bot.services.pod_active import ACTIVE_POD_MANAGERS
from bot.services.pod_draft_manager import PodDraftManager
from bot.services.pod_join_button import JoinDraftButton
from bot.services.pod_schedule import SCHEDULE_TZ
from bot.services.pod_slot import regular_pod_display_name


STARTS_AT = datetime(2026, 12, 28, 19, 0, tzinfo=timezone.utc)
PARENT_THREAD = 900
SEVEN = "11 12 13 14 15 16 17"
NO_SHOW = "18"


def test_table_2_gives_up_its_next_alc_player_and_calls_its_own_maybe(evening):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    table_2 = evening.table(confirmed="21 22 23 24 25 26", in_lobby="21 22 23 24 25 26", maybe="31", practice=False)
    evening.qualify("22 23")

    async def play() -> None:
        await table_1.end_wait()
        assert table_1.pinged() == ["22"]
        assert table_2.thread.sent == []
        await evening.open_link("22", table_1)

    evening.run(play)

    assert table_1.players_in_lobby() == f"{SEVEN} 22"
    assert "22" in table_1.roster()
    assert table_2.roster() == ["21", "23", "24", "25", "26"]
    assert table_2.pinged() == ["31"]
    assert "3" in table_2.thread.sent[0]


@pytest.mark.parametrize("state", ["ready_check_active", "_draft_start_in_flight", "drafting", "draft_complete"])
def test_a_table_past_its_lobby_is_left_alone(evening, state):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    seated = "21 22 23 24 25 26 27"
    table_2 = evening.table(confirmed=seated, in_lobby=seated, maybe="31", practice=False)
    evening.qualify("22 23")
    setattr(table_2.manager, state, True)

    async def play() -> None:
        await table_1.end_wait()
        await evening.open_link("31", table_1)

    evening.run(play)

    assert table_1.pinged() == ["31"]
    assert table_1.players_in_lobby() == f"{SEVEN} 31"
    assert table_2.thread.sent == []
    assert len(table_2.roster()) == 7


def test_a_short_table_2_never_asks_table_1_for_a_player(evening):
    evening.table(confirmed=SEVEN, in_lobby=SEVEN)
    table_2 = evening.table(confirmed="21 22 23 24 25 26 27 28", in_lobby="21 22 23 24 25 26 27", maybe="31")
    evening.qualify(f"{SEVEN} 21 22 23 24 25 26 27 28")

    evening.run(table_2.end_wait)

    assert table_2.pinged() == ["31"]


def test_a_maybe_already_in_another_lobby_is_not_pinged(evening):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN, maybe="31 32")
    evening.table(confirmed="21 22 23 24 25 26 27", in_lobby="21 22 23 24 25 26 27 31", practice=False)

    evening.run(table_1.end_wait)

    assert table_1.pinged() == ["32"]


def test_no_call_goes_out_when_the_missing_player_arrives_at_the_last_second(evening, monkeypatch):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN, maybe="31")

    async def arrive_during_the_refresh() -> None:
        table_1.manager.session_users.append(_user(NO_SHOW))

    monkeypatch.setattr(table_1.manager.seat_list, "_refresh", arrive_during_the_refresh)

    evening.run(table_1.end_wait)

    assert table_1.thread.sent == []


def test_a_table_an_organizer_capped_at_six_only_calls_for_the_seat_it_has(evening):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    table_2 = evening.table(confirmed="21 22 23 24 25 26", in_lobby="21 22 23 24 25 26", maybe="31", practice=False)
    table_2.manager.max_players = 6
    evening.qualify("22")

    async def play() -> None:
        await table_1.end_wait()
        await evening.open_link("22", table_1)

    evening.run(play)

    assert "1 seat open" in table_2.thread.sent[0]


def test_an_unreachable_parent_thread_leaves_the_call_in_the_table_thread(evening, monkeypatch):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    evening.table(confirmed="21 22 23 24 25 26 27 28", in_lobby="21 22 23 24 25 26 27 28", practice=False)

    async def drop_the_connection(_content: str) -> None:
        raise ConnectionError("network is down")

    monkeypatch.setattr(evening.parent, "send", drop_the_connection)

    evening.run(table_1.end_wait)

    assert table_1.manager.draftmancer_url in table_1.thread.sent[0]


def test_a_failed_lookup_still_posts_the_call(evening, monkeypatch):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)

    async def fail(*_args) -> None:
        raise RuntimeError("no database")

    monkeypatch.setattr(pod_sub_call, "find_players_to_ask", fail)

    evening.run(table_1.end_wait)

    assert len(table_1.thread.sent) == 1
    assert table_1.manager.draftmancer_url in table_1.thread.sent[0]


def test_a_player_who_leaves_a_ready_check_is_replaced_too(evening):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    table_2 = evening.table(confirmed="21 22 23 24 25 26", in_lobby="21 22 23 24 25 26", maybe="31", practice=False)
    evening.qualify("22")

    async def play() -> None:
        await table_1.end_wait()
        table_2.manager.ready_check_active = True
        await evening.open_link("22", table_1)

    evening.run(play)

    assert table_2.pinged() == ["31"]


def test_table_2_pings_its_maybe_players_once_when_the_move_comes_before_its_own_call(evening):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    table_2 = evening.table(confirmed="21 22 23 24 25 26", in_lobby="21 22 23 24 25 26", maybe="31", practice=False)
    evening.qualify("22")

    async def play() -> None:
        table_2.manager.scheduled_start = datetime.now(timezone.utc) + timedelta(minutes=5)
        table_2.manager.open_rider_window(8, ["<@31>"])
        await table_1.end_wait()
        await evening.open_link("22", table_1)
        await table_2.manager._ask_the_riders_in()

    evening.run(play)

    assert table_2.pinged() == ["31"]


def test_table_2_calls_in_the_parent_thread_when_it_has_no_maybe_players(evening):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    table_2 = evening.table(confirmed="21 22 23 24 25 26 27", in_lobby="21 22 23 24 25 26 27", practice=False)
    evening.qualify("22")

    async def play() -> None:
        await table_1.end_wait()
        await evening.open_link("22", table_1)

    evening.run(play)

    assert f"<#{PARENT_THREAD}>" in table_2.thread.sent[0]
    assert len(evening.parent.sent) == 1
    assert f"<#{table_2.thread.id}>" in evening.parent.sent[0]


@pytest.mark.parametrize("sub, qualified", [("22", "22"), ("31", "")])
def test_a_called_sub_who_presses_join_draft_gets_the_link_of_the_table_that_called(evening, sub, qualified):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    table_2 = evening.table(confirmed="21 22 23 24 25 26", in_lobby="21 22 23 24 25 26", maybe="31", practice=False)
    evening.qualify(qualified)

    async def play() -> list[str]:
        await table_1.end_wait()
        return await evening.press_join_draft(sub, table_1)

    answers = evening.run(play)

    assert table_1.pinged() == [sub]
    assert table_1.manager.session_id in answers[0]
    assert len(table_2.roster()) == 6


def test_a_late_press_sends_the_player_back_to_table_2_once_the_seat_is_gone(evening):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    table_2 = evening.table(confirmed="21 22 23 24 25 26", in_lobby="21 22 23 24 25 26", practice=False)
    evening.qualify("22")

    async def play() -> list[str]:
        await table_1.end_wait()
        await evening.open_link(NO_SHOW, table_1)
        return await evening.press_join_draft("22", table_1)

    answers = evening.run(play)

    assert table_2.manager.session_id in answers[0]
    assert "22" in table_2.roster()


def test_dec_30_early_table_3_gives_a_player_while_table_2_ready_checks(evening):
    table_1 = evening.table(confirmed=f"{SEVEN} {NO_SHOW}", in_lobby=SEVEN)
    eight = "21 22 23 24 25 26 27 28"
    table_2 = evening.table(confirmed=eight, in_lobby=eight)
    table_3 = evening.table(confirmed="31 32 33 34 35 36 37 38", in_lobby="31 32 33 34 35 36", maybe="41 42")
    evening.qualify(f"{SEVEN} {NO_SHOW} {eight} 31 32 33 34 35 36 37 38")
    table_2.manager.ready_check_active = True

    async def play() -> None:
        await table_1.end_wait()
        await evening.open_link("31", table_1)

    evening.run(play)

    assert table_1.pinged() == ["31"]
    assert table_2.thread.sent == []
    assert "31" not in table_3.roster()
    assert table_3.pinged() == ["41", "42"]


@pytest.fixture
def evening(session, monkeypatch):
    monkeypatch.setattr(pod_active, "_ROOM_ARRIVALS_HOOK", None)
    monkeypatch.setattr(pod_seat_list, "show_lobby_roster", _no_card)
    monkeypatch.setattr(pod_join_button, "_record_press", lambda *_args, **_kwargs: None)
    ACTIVE_POD_MANAGERS.clear()
    evening = _Evening(session)
    monkeypatch.setattr(pod_active, "_ROLE_HOLDERS_HOOK", lambda _role_name: evening.qualified_ids)
    yield evening
    ACTIVE_POD_MANAGERS.clear()


class _Thread:
    def __init__(self, thread_id: int) -> None:
        self.id = thread_id
        self.sent: list[str] = []
        self.guild = SimpleNamespace(get_member=lambda _discord_id: None)

    async def send(self, content: str, **_kwargs) -> None:
        self.sent.append(content)


@dataclass
class _Table:
    session: object
    manager: PodDraftManager
    thread: _Thread

    async def end_wait(self) -> None:
        await self.manager.seat_list._end_wait_at(datetime.now(timezone.utc))

    def pinged(self) -> list[str]:
        pinged = []
        for text in self.thread.sent:
            for part in text.split("<@")[1:]:
                pinged.append(part.split(">")[0])
        return pinged

    def players_in_lobby(self) -> str:
        return " ".join(user["userID"] for user in self.manager.session_users)

    def roster(self) -> list[str]:
        self.session.expire_all()
        rows = (
            self.session.query(PodSignalMember.discord_user_id)
            .join(PodSignal, PodSignal.id == PodSignalMember.signal_id)
            .filter(PodSignal.event_id == self.manager.event_id, PodSignalMember.rsvp == pod_signals.RSVP_YES)
        )
        return sorted(discord_id for discord_id, in rows)


class _Evening:
    def __init__(self, session) -> None:
        self.session = session
        self.qualified_ids: frozenset[str] = frozenset()
        self.parent = _Thread(PARENT_THREAD)
        self.tables: list[_Table] = []
        self.bot = SimpleNamespace(
            user=SimpleNamespace(id=1), get_channel=self._channel, fetch_channel=self._fetch_channel,
        )

    def qualify(self, discord_ids: str) -> None:
        self.qualified_ids = frozenset(discord_ids.split())

    def table(self, *, confirmed: str, in_lobby: str, maybe: str = "", practice: bool = True) -> _Table:
        index = len(self.tables) + 1
        base = "TRK Dec 28 Early ALC Practice" if practice else regular_pod_display_name("TRK", STARTS_AT)
        event_id, name, thread = f"table-{index}", f"{base} {index}", _Thread(index)
        self.session.add(PodDraftEvent(
            id=event_id, set_code="TRK", name=name, event_time=STARTS_AT, event_date=STARTS_AT.date(),
            discord_thread_id=str(index), socket_status="connected", draftmancer_session=f"LLU-SCENARIO-{index}",
        ))
        signal = PodSignal(
            kind=pod_signals.KIND_SCHEDULED, bucket=pod_signals.SCHEDULED_BUCKET, guild_id="1", channel_id="2",
            message_id=f"m{index}", signal_date=datetime.now(SCHEDULE_TZ).date(), status=pod_signals.STATUS_FIRED,
            event_id=event_id, discussion_thread_id=str(PARENT_THREAD) if index == 1 else None,
        )
        self.session.add(signal)
        self.session.flush()
        for discord_id in confirmed.split():
            self._sign_up(signal, discord_id, pod_signals.RSVP_YES, STARTS_AT)
        for discord_id in maybe.split():
            self._sign_up(signal, discord_id, pod_signals.RSVP_MAYBE, None)
        self.session.commit()
        manager = PodDraftManager(
            self.bot, event_id, f"LLU-SCENARIO-{index}", index, "TRK", 8, event_name=name,
            draftmancer_url=f"https://draftmancer.com/?session=LLU-SCENARIO-{index}",
        )
        manager.max_players = 8
        manager.scheduled_start = STARTS_AT
        manager.lobby_link_message = object()
        manager.refresh_lobby_now = _no_card
        manager._schedule_lobby_refresh = lambda: None
        manager.session_users = [_user(discord_id) for discord_id in in_lobby.split()]
        ACTIVE_POD_MANAGERS[event_id] = manager
        table = _Table(self.session, manager, thread)
        self.tables.append(table)
        return table

    def run(self, play: Callable[[], Awaitable]):
        async def play_to_the_end():
            result = await play()
            await _settle()
            return result

        return asyncio.run(play_to_the_end())

    async def open_link(self, discord_id: str, table: _Table) -> None:
        for other in self.tables:
            other.manager.session_users = [user for user in other.manager.session_users if user["userID"] != discord_id]
        table.manager.session_users.append(_user(discord_id))
        await table.manager._sync_thread_membership()
        await _settle()

    async def press_join_draft(self, discord_id: str, table: _Table) -> list[str]:
        answers: list[str] = []

        async def answer(content: str, **_kwargs) -> None:
            answers.append(content)

        interaction = SimpleNamespace(
            user=SimpleNamespace(id=int(discord_id), display_name=f"player{discord_id}"), guild_id=1,
            response=SimpleNamespace(defer=_no_card, send_message=answer), followup=SimpleNamespace(send=answer),
        )
        await JoinDraftButton(table.manager.session_id).callback(interaction)
        await _settle()
        return answers

    def _sign_up(self, signal: PodSignal, discord_id: str, rsvp: str, confirmed_at: datetime | None) -> None:
        name = f"player{discord_id}"
        self.session.add(Player(slug=name, discord_id=discord_id, display_name=name, arena_name=f"{name}#1"))
        self.session.add(PodSignalMember(
            signal_id=signal.id, discord_user_id=discord_id, display_name=name, rsvp=rsvp, confirmed_at=confirmed_at,
            created_at=STARTS_AT - timedelta(hours=1) + timedelta(minutes=int(discord_id)),
        ))

    def _channel(self, channel_id: int) -> _Thread | None:
        for table in self.tables:
            if table.thread.id == channel_id:
                return table.thread
        return self.parent if channel_id == PARENT_THREAD else None

    async def _fetch_channel(self, channel_id: int) -> _Thread | None:
        return self._channel(channel_id)


async def _settle() -> None:
    while discord_helpers._detached:
        await asyncio.gather(*discord_helpers._detached)


async def _no_card(*_args, **_kwargs) -> None:
    return None


def _user(discord_id: str) -> dict:
    return {"userID": discord_id, "userName": f"player{discord_id}#1"}
