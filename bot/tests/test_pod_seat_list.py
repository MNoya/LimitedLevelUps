from datetime import datetime, timedelta, timezone

import pytest

from bot.commands.test_group import HALL_OF_FAME
from bot.models import Player, PodDraftEvent, PodDraftParticipant, PodSignal, PodSignalMember
from bot.services import pod_confirm, pod_seat_list, pod_signals, pod_staging
from bot.services.pod_confirm import PracticeSeatOrder, shown_pod_counts
from bot.services.pod_schedule import SCHEDULE_TZ
from bot.services.pod_seat_list import SeatedLobby, SeatPlan, players_in_lobby, seat_plan_sync
from bot.services.pod_staging import Signup
from bot.services.pod_table_trim import Seat


EVENT_ID = "contested-event"
QUALIFIED = frozenset({"5", "6"})


def test_the_seats_after_the_qualified_players_go_to_the_fewest_pods_in_the_last_week(session, pod):
    _played(session, "2", days_ago=3)
    _played(session, "2", days_ago=5)
    _played(session, "3", days_ago=10)

    plan = seat_plan_sync(EVENT_ID, capacity=4)

    assert _ids(plan.seated) == ["5", "6", "1", "3"]
    assert _ids(plan.waitlist) == ["4", "2"]


def test_the_first_six_qualified_signups_keep_their_seats_from_later_ones_with_fewer_pods(session, pod, monkeypatch):
    everyone = frozenset(str(number) for number in range(1, 10))
    for module in (pod_seat_list, pod_staging, pod_confirm):
        monkeypatch.setattr(module, "qualified_ids_for_event", lambda *_: everyone)
    _sign_up(session, "7", "8", "9")
    for discord_id in ("1", "6", "7"):
        _played(session, discord_id, days_ago=2)

    plan = seat_plan_sync(EVENT_ID, capacity=8)

    assert _ids(plan.seated) == ["1", "2", "3", "4", "5", "6", "8", "9"]
    assert _ids(plan.waitlist) == ["7"]


def test_pod_counts_show_only_for_players_whose_seat_they_decide():
    names = {str(number): HALL_OF_FAME[number] for number in range(10)}
    seat_order = PracticeSeatOrder(dict.fromkeys(names, 3), locked_ids=frozenset("012345"))

    eight_qualified = shown_pod_counts(seat_order, [str(number) for number in range(8)], names)
    nine_qualified = shown_pod_counts(seat_order, [str(number) for number in range(9)], names)

    assert set(eight_qualified) == {HALL_OF_FAME[8], HALL_OF_FAME[9]}
    assert set(nine_qualified) == set(HALL_OF_FAME[6:10])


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


def _seated_lobby(seated: str, waitlist: str, present: str, capacity: int) -> SeatedLobby:
    plan = SeatPlan(_signups(seated), _signups(waitlist))
    return SeatedLobby(plan, frozenset(present), capacity, seats_taken=len(present))


def _signups(discord_ids: str) -> tuple[Signup, ...]:
    return tuple(Signup(discord_id, discord_id, True) for discord_id in discord_ids)


def _ids(signups) -> list[str]:
    return [signup.discord_id for signup in signups]


def _sign_up(session, *discord_ids: str) -> None:
    signal = session.query(PodSignal).one()
    now = datetime.now(timezone.utc)
    for index, discord_id in enumerate(discord_ids):
        name = HALL_OF_FAME[int(discord_id) - 1]
        session.add(Player(slug=f"p{discord_id}", discord_id=discord_id, display_name=name))
        session.add(PodSignalMember(
            signal_id=signal.id, discord_user_id=discord_id, display_name=name, rsvp=pod_signals.RSVP_YES,
            created_at=now + timedelta(minutes=index), confirmed_at=now,
        ))
    session.commit()


def _played(session, discord_id: str, days_ago: int) -> None:
    event_time = datetime.now(timezone.utc) - timedelta(days=days_ago)
    event = PodDraftEvent(
        set_code="MSH", name=f"Past Pod {discord_id} {days_ago}", event_time=event_time, event_date=event_time.date(),
        discord_thread_id="43", socket_status="done", draftmancer_session=f"LLU-PAST-{discord_id}-{days_ago}",
    )
    session.add(event)
    session.flush()
    player = session.query(Player).filter_by(discord_id=discord_id).one()
    session.add(PodDraftParticipant(event_id=event.id, player_id=player.id, display_name=player.display_name))
    session.commit()


def _session_factory(session):
    class _Ctx:
        def __enter__(self):
            return session

        def __exit__(self, *exc):
            return False

    return lambda: _Ctx()
