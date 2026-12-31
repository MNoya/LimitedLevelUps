import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from bot.commands.test_group import HALL_OF_FAME
from bot.models import Player, PodDraftEvent, PodSignal, PodSignalMember
from bot.services import pod_confirm, pod_draft_manager, pod_seat_list, pod_signals, pod_staging
from bot.services.lobby_embed import MSG_PRACTICE_NEXT_UP
from bot.services.pod_draft_manager import PodDraftManager
from bot.services.pod_launch import LobbyRosters
from bot.services.pod_schedule import SCHEDULE_TZ
from bot.services.pod_seat_list import SeatedLobby, SeatPlan, players_in_lobby, seat_plan_sync
from bot.services.pod_staging import Signup
from bot.services.pod_table_trim import Seat


EVENT_ID = "contested-event"
QUALIFIED = frozenset({"5", "6"})


def test_qualified_players_sit_first_and_signup_order_decides_the_rest(session, pod):
    plan = seat_plan_sync(EVENT_ID, capacity=4)

    assert _ids(plan.seated) == ["5", "6", "1", "2"]
    assert _ids(plan.waitlist) == ["3", "4"]


@pytest.mark.parametrize("in_lobby, seated, asked_to_leave", [
    ("5634", ["5", "6", "3", "4"], []),
    ("5123", ["5", "6", "1", "2"], ["3"]),
])
def test_only_a_qualified_player_takes_a_seat_from_someone_in_a_full_lobby(
    session, pod, in_lobby, seated, asked_to_leave,
):
    present = {discord_id: HALL_OF_FAME[int(discord_id) - 1] for discord_id in in_lobby}

    plan = seat_plan_sync(EVENT_ID, capacity=4, in_lobby=present, lobby_is_full=True)

    assert _ids(plan.seated) == seated
    assert _ids(SeatedLobby(plan, frozenset(present), 4, seats_taken=4).leaving) == asked_to_leave


@pytest.mark.parametrize("opened_before_start, settled_after_start", [(10, 0), (4, 1), (0, 5)])
def test_seats_are_final_at_the_start_unless_the_tables_opened_late(opened_before_start, settled_after_start):
    starts_at = datetime(2026, 12, 28, 19, 0, tzinfo=timezone.utc)
    manager = PodDraftManager(object(), EVENT_ID, "sid", 42, "TRK", 8, event_name="TRK Dec 28 ALC Practice")
    manager.scheduled_start = starts_at
    manager.lobby_opened_at = starts_at - timedelta(minutes=opened_before_start)

    hold = manager.practice_table_hold()

    assert hold.ends_at == starts_at + timedelta(minutes=settled_after_start)


def test_a_lobby_full_of_qualified_players_can_start_without_the_missing_one(monkeypatch):
    everyone = [(str(number), HALL_OF_FAME[number]) for number in range(9)]
    rosters = LobbyRosters(everyone[:8], everyone[:8], [], [], waitlist=everyone[8:])
    manager = _practice_manager()
    monkeypatch.setattr(pod_draft_manager, "lobby_rosters_for", lambda _event_id: _answer(rosters))
    monkeypatch.setattr(
        pod_draft_manager, "qualified_ids_for_event", lambda *_: frozenset(discord_id for discord_id, _ in everyone),
    )
    in_lobby = [(name, name) for _, name in everyone[1:]]

    assert asyncio.run(manager.practice_seats_missing(in_lobby, None)) == []


def test_the_waitlist_is_called_when_a_player_leaves_right_after_the_start(session, pod, monkeypatch):
    lobby = {discord_id: HALL_OF_FAME[int(discord_id) - 1] for discord_id in "5612"}
    manager, sent = _practice_lobby(monkeypatch, lobby)

    async def leave_after_the_start() -> None:
        await manager.seat_list._refresh()
        await manager.seat_list._end_wait_at(datetime.now(timezone.utc))
        del lobby["2"]
        session.query(PodSignalMember).filter_by(discord_user_id="2").one().rsvp = pod_signals.RSVP_NO
        session.commit()
        await manager.seat_list._refresh()

    asyncio.run(leave_after_the_start())

    assert sent == [MSG_PRACTICE_NEXT_UP.format(next_up="<@3>")]


@pytest.mark.parametrize("declined, roster_cards", [("34", 0), ("4", 1)])
def test_a_split_table_shows_a_roster_card_only_for_a_waitlist_beyond_the_no_show(
    session, pod, monkeypatch, declined, roster_cards,
):
    session.query(PodSignalMember).filter(PodSignalMember.discord_user_id.in_(list(declined))).update(
        {"rsvp": pod_signals.RSVP_NO},
    )
    session.commit()
    lobby = {discord_id: HALL_OF_FAME[int(discord_id) - 1] for discord_id in "561"}
    manager, _sent = _practice_lobby(monkeypatch, lobby)
    manager.event_name = "TRK Dec 28 ALC Practice 1"
    manager.reconnect = False
    manager.lobby_link_message = object()
    manager.seat_list._shown = None
    posted = []

    async def record_card(*_args, **_kwargs) -> None:
        posted.append(True)

    monkeypatch.setattr(pod_seat_list, "show_lobby_roster", record_card)

    async def sub_takes_the_seat() -> None:
        await manager.seat_list._end_wait_at(datetime.now(timezone.utc))
        lobby["sub"] = HALL_OF_FAME[6]
        await manager.seat_list._refresh()

    asyncio.run(sub_takes_the_seat())

    assert len(posted) == roster_cards


def test_a_restart_keeps_the_time_to_join_and_the_seats(pod, monkeypatch):
    opened_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    manager, _sent = _practice_lobby(monkeypatch, {"5": HALL_OF_FAME[4]}, link_posted_at=opened_at)

    async def restart() -> None:
        await manager.restore_practice_lobby_opening()
        await manager.seat_list._settle_after_restart()

    asyncio.run(restart())

    assert manager.practice_table_hold().ends_at == opened_at + PodDraftManager.PRACTICE_TIME_TO_JOIN
    assert manager.seat_list._settled_ids == {"5"}


def test_everyone_in_a_practice_queue_holds_their_place_without_confirming(session, pod):
    session.query(PodSignal).one().kind = pod_signals.KIND_QUEUE
    session.query(PodSignalMember).update({"confirmed_at": None})
    session.commit()

    plan = seat_plan_sync(EVENT_ID, capacity=4)

    assert _ids(plan.seated) == ["5", "6", "1", "2"]
    assert _ids(plan.waitlist) == ["3", "4"]
    assert plan.from_queue


def test_a_player_who_took_a_seat_when_the_wait_ended_keeps_it_from_a_late_qualified_player(session, pod):
    plan = seat_plan_sync(EVENT_ID, capacity=4, settled_ids=frozenset({"1", "2", "3", "6"}))

    assert _ids(plan.seated) == ["6", "1", "2", "3"]
    assert _ids(plan.waitlist) == ["5", "4"]


def test_being_in_the_draftmancer_lobby_counts_as_confirmed_even_without_a_signup(session, pod, monkeypatch):
    qualified = QUALIFIED | {"late"}
    monkeypatch.setattr(pod_seat_list, "qualified_ids_for_event", lambda *_: qualified)
    monkeypatch.setattr(pod_confirm, "qualified_ids_for_event", lambda *_: qualified)
    monkeypatch.setattr(pod_staging, "qualified_ids_for_event", lambda *_: qualified)
    session.query(PodSignalMember).filter_by(discord_user_id="1").one().confirmed_at = None
    session.commit()

    without_lobby = seat_plan_sync(EVENT_ID, capacity=4)
    with_lobby = seat_plan_sync(EVENT_ID, capacity=4, in_lobby={"1": HALL_OF_FAME[0], "late": HALL_OF_FAME[6]})

    assert _ids(without_lobby.seated + without_lobby.waitlist) == ["5", "6", "2", "3", "4"]
    assert _ids(with_lobby.seated) == ["5", "6", "late", "1"]


def test_a_player_who_joined_the_lobby_keeps_their_place_after_leaving_it(session, pod, monkeypatch):
    session.query(PodSignalMember).filter_by(discord_user_id="1").one().confirmed_at = None
    session.commit()
    monkeypatch.setattr(pod_draft_manager, "discord_ids_for_names_sync", lambda names: {"arena#1": "1"})
    manager = PodDraftManager(object(), EVENT_ID, "sid", 42, "MSH", 8)
    manager.session_users = [{"userID": "u1", "userName": "arena#1"}]
    monkeypatch.setattr(manager, "practice_table_hold", lambda: object())
    monkeypatch.setattr(manager, "_fetch_thread", _thread_without_members)

    asyncio.run(manager._sync_thread_membership())

    assert _ids(seat_plan_sync(EVENT_ID, capacity=4).seated) == ["5", "6", "1", "2"]


def test_one_draftmancer_seat_never_counts_as_two_players():
    signups = [Signup("1", HALL_OF_FAME[0], True), Signup("2", HALL_OF_FAME[1], True)]
    seats = [Seat("s1", "arena#1", "1"), Seat("s2", HALL_OF_FAME[1], "other"), Seat("s3", "walkin#3", "3")]
    display_names = {"arena#1": HALL_OF_FAME[0], HALL_OF_FAME[1]: HALL_OF_FAME[5], "walkin#3": HALL_OF_FAME[2]}

    in_lobby = players_in_lobby(seats, signups, display_names)

    assert in_lobby == {"1": HALL_OF_FAME[0], "2": HALL_OF_FAME[1], "3": HALL_OF_FAME[2]}


def test_a_full_lobby_asks_the_last_in_line_to_leave_for_a_missing_seat_holder():
    lobby = _seated_lobby(seated="abcdefgh", waitlist="ij", present="abcdefgi", capacity=8)

    assert _ids(lobby.missing) == ["h"]
    assert _ids(lobby.leaving) == ["i"]


def test_nobody_is_asked_to_leave_while_the_lobby_has_room():
    lobby = _seated_lobby(seated="abcdefgh", waitlist="ij", present="abcdefi", capacity=8)

    assert lobby.leaving == []


def test_the_waitlist_takes_the_open_seats_when_the_wait_ends():
    lobby = _seated_lobby(seated="abcdefgh", waitlist="ij", present="abcdef", capacity=8)

    assert _ids(lobby.missing) == ["g", "h"]
    assert _ids(lobby.next_up) == ["i", "j"]


def test_a_no_show_loses_their_place_to_a_sub_until_they_join(session, pod):
    no_shows = frozenset({"6"})

    away = seat_plan_sync(EVENT_ID, capacity=4, settled_ids=frozenset("512"), no_show_ids=no_shows)
    back = seat_plan_sync(
        EVENT_ID, capacity=4, in_lobby={"6": HALL_OF_FAME[5]}, settled_ids=frozenset("512"), no_show_ids=no_shows,
    )

    assert _ids(away.seated) == ["5", "1", "2", "3"]
    assert _ids(back.seated) == ["5", "1", "2", "6"]


@pytest.fixture
def pod(session, monkeypatch):
    factory = _session_factory(session)
    monkeypatch.setattr(pod_seat_list, "SessionLocal", factory)
    monkeypatch.setattr(pod_staging, "SessionLocal", factory)
    monkeypatch.setattr(pod_confirm, "SessionLocal", factory)
    monkeypatch.setattr(pod_seat_list, "qualified_ids_for_event", lambda *_: QUALIFIED)
    monkeypatch.setattr(pod_staging, "qualified_ids_for_event", lambda *_: QUALIFIED)
    monkeypatch.setattr(pod_confirm, "qualified_ids_for_event", lambda *_: QUALIFIED)
    monkeypatch.setattr(pod_confirm, "practice_for_event", lambda *_: object())
    monkeypatch.setattr(pod_staging, "practice_for_event", lambda *_: object())
    starts_at = datetime.now(timezone.utc) + timedelta(hours=1)
    session.add(PodDraftEvent(
        id=EVENT_ID, set_code="MSH", name="Contested Pod", event_time=starts_at, event_date=starts_at.date(),
        discord_thread_id="42", socket_status="pending", draftmancer_session="LLU-CONTESTED",
    ))
    signal = PodSignal(
        kind=pod_signals.KIND_SCHEDULED, bucket=pod_signals.SCHEDULED_BUCKET, guild_id="1", channel_id="2",
        message_id="m1", signal_date=datetime.now(SCHEDULE_TZ).date(), status=pod_signals.STATUS_FIRED,
        event_id=EVENT_ID,
    )
    session.add(signal)
    session.flush()
    signed_up_at = datetime.now(timezone.utc) - timedelta(days=1)
    for index in range(6):
        discord_id = str(index + 1)
        session.add(Player(slug=f"p{discord_id}", discord_id=discord_id, display_name=HALL_OF_FAME[index]))
        session.add(PodSignalMember(
            signal_id=signal.id, discord_user_id=discord_id, display_name=HALL_OF_FAME[index],
            rsvp=pod_signals.RSVP_YES, created_at=signed_up_at + timedelta(minutes=index),
            confirmed_at=signed_up_at + timedelta(hours=1),
        ))
    session.commit()


def _practice_manager() -> PodDraftManager:
    bot = SimpleNamespace(user=SimpleNamespace(id=1))
    manager = PodDraftManager(bot, EVENT_ID, "sid", 42, "TRK", 4, event_name="TRK Dec 28 ALC Practice", reconnect=True)
    manager.scheduled_start = datetime(2026, 12, 28, 19, 0, tzinfo=timezone.utc)
    manager.lobby_opened_at = datetime.now(timezone.utc)
    return manager


def _practice_lobby(monkeypatch, lobby: dict[str, str], link_posted_at: datetime | None = None):
    manager = _practice_manager()
    manager.max_players = 4
    sent: list[str] = []
    link = SimpleNamespace(author=manager.bot.user, content="<https://d/?session=sid>", created_at=link_posted_at)

    async def history(**_kwargs):
        yield link

    async def send(text: str, **_kwargs):
        sent.append(text)

    thread = SimpleNamespace(send=send, history=history)
    monkeypatch.setattr(manager, "_fetch_thread", lambda: _answer(thread))
    monkeypatch.setattr(manager, "classified_session_users", lambda: _answer([(name, name) for name in lobby.values()]))
    monkeypatch.setattr(manager, "room_seats", lambda: _answer([Seat(key, lobby[key], key) for key in lobby]))
    monkeypatch.setattr(pod_seat_list, "show_lobby_roster", lambda *_args, **_kwargs: _answer(None))
    manager.seat_list._shown = {}
    return manager, sent


async def _answer(value):
    return value


async def _thread_without_members():
    return SimpleNamespace(guild=SimpleNamespace(get_member=lambda _: None))


def _seated_lobby(seated: str, waitlist: str, present: str, capacity: int) -> SeatedLobby:
    plan = SeatPlan(_signups(seated), _signups(waitlist))
    return SeatedLobby(plan, frozenset(present), capacity, seats_taken=len(present))


def _signups(discord_ids: str) -> tuple[Signup, ...]:
    return tuple(Signup(discord_id, discord_id, True) for discord_id in discord_ids)


def _ids(signups) -> list[str]:
    return [signup.discord_id for signup in signups]


def _session_factory(session):
    class _Ctx:
        def __enter__(self):
            return session

        def __exit__(self, *exc):
            return False

    return lambda: _Ctx()
