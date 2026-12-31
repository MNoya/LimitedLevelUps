import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import discord
import pytest
from sqlalchemy import select

from bot.discord_helpers import BuriedCardCounter
from bot.models import PodDraftEvent, PodSignal, PodSignalMember
from bot.services import pod_active, pod_confirm, pod_hold_view, pod_launch, pod_signals
from bot.services.pod_confirm import (
    Attendance,
    confirm_present_players_sync,
    ready_to_open_early,
    opens_confirmation,
    plan_tables,
    seating_plan,
    table_capacity_for,
)
from bot.services import pod_staging
from bot.services.pod_staging import Signup, deal_into_plan
from bot.services.pod_roster_fields import FIELD_VALUE_LIMIT, add_table_plan_fields
from bot.services.pod_hold_view import can_open_tables
from bot.services.pod_launch import set_rsvp
from bot.tasks import pod_draft_reminder as reminder
from bot.tasks.pod_daily_poll import build_reminder_view
from bot.services.pod_schedule import SCHEDULE_TZ


MESSAGE_ID = "9101"


def _session_factory(session):
    class _Ctx:
        def __enter__(self):
            return session

        def __exit__(self, *exc):
            return False

    return lambda: _Ctx()

HALL_OF_FAME = ("Finkel", "LSV", "Reid", "Nassif", "Chapin", "Budde")


@pytest.fixture
def scheduled_signal(session):
    signal = PodSignal(
        kind=pod_signals.KIND_SCHEDULED,
        bucket=pod_signals.SCHEDULED_BUCKET,
        guild_id="1",
        channel_id="2",
        message_id=MESSAGE_ID,
        signal_date=datetime.now(SCHEDULE_TZ).date(),
        slot_time=datetime.now(timezone.utc) + timedelta(hours=1),
        status=pod_signals.STATUS_FIRED,
    )
    session.add(signal)
    session.flush()
    return signal


@pytest.mark.parametrize("players, seating, waiting", [
    (6, ((6, 6),), 0),
    (7, ((7, 8),), 0),
    (8, ((8, 8),), 0),
    (9, ((9, 10),), 0),
    (10, ((10, 10),), 0),
    (11, ((10, 10),), 1),
    (12, ((6, 6), (6, 6)), 0),
    (13, ((6, 6), (7, 8)), 0),
    (14, ((8, 8), (6, 6)), 0),
    (15, ((8, 8), (7, 8)), 0),
    (16, ((8, 8), (8, 8)), 0),
    (18, ((8, 8), (10, 10)), 0),
    (19, ((10, 10), (9, 10)), 0),
    (20, ((8, 8), (6, 6), (6, 6)), 0),
    (30, ((8, 8), (8, 8), (8, 8), (6, 6)), 0),
])
def test_plan_seats_players_in_real_pods(players, seating, waiting):
    plan = plan_tables(players)

    assert tuple((t.seated, t.capacity) for t in plan.tables) == seating
    assert plan.waiting == waiting


def test_every_player_is_seated_or_waiting_at_a_real_pod():
    for players in range(6, 41):
        plan = plan_tables(players)

        assert plan.seated + plan.waiting == players
        assert all(t.seated >= 6 for t in plan.tables)
        assert all(t.capacity in (6, 8, 10) for t in plan.tables)


@pytest.mark.parametrize("seatable, capacity", [
    (8, 8),
    (9, 10),
    (11, 10),
    (12, 10),
    (16, 10),
    (6, 8),
    (0, 8),
])
def test_a_table_opens_wide_enough_for_everyone_it_carries(seatable, capacity):
    assert table_capacity_for(seatable) == capacity


def test_only_eleven_leaves_anyone_without_a_table():
    waiting = [players for players in range(6, 41) if plan_tables(players).waiting]

    assert waiting == [11]


def test_expected_counts_an_unanswered_yes_but_not_an_unanswered_maybe():
    attendance = Attendance(confirmed=("Finkel",), yes=("LSV", "Reid"), maybe=("Nassif",))

    assert attendance.expected == 3
    assert attendance.signed_up == 4


@pytest.mark.parametrize("yes_count, opens", [(7, False), (8, True), (9, True)])
def test_confirmation_opens_at_a_full_table_of_yes(yes_count, opens):
    attendance = Attendance(yes=tuple(HALL_OF_FAME[:1] * yes_count))

    assert opens_confirmation(attendance) is opens


@pytest.mark.parametrize("confirmed, pending, maybes, ready", [
    (16, 0, 0, True),
    (18, 0, 0, True),
    (14, 0, 0, True),
    (10, 0, 0, True),
    (9, 0, 0, True),
    (10, 1, 0, False),
    (16, 0, 1, False),
    (16, 1, 0, False),
    (17, 0, 0, False),
    (11, 0, 0, False),
    (0, 0, 0, False),
])
def test_a_hold_opens_early_when_nobody_is_unanswered_into_one_room_or_complete_tables(
    confirmed, pending, maybes, ready,
):
    attendance = Attendance(
        confirmed=("Finkel",) * confirmed, yes=("LSV",) * pending, maybe=("Reid",) * maybes,
    )

    result = ready_to_open_early(attendance)

    assert result is ready


@pytest.mark.parametrize("minutes_out, opens, notices", [(6, False, 1), (4, True, 1)])
def test_an_all_confirmed_hold_announces_then_opens_no_sooner_than_t_minus_5(
    monkeypatch, minutes_out, opens, notices,
):
    event_id = "held-pod"
    released = []
    posted = []
    event_time = datetime.now(timezone.utc) + timedelta(minutes=minutes_out)
    pod_launch.forget_hold(event_id)
    monkeypatch.setitem(pod_active.ATTENDANCE_HOLDS, event_id, True)
    monkeypatch.setattr(pod_launch, "opens_by_hand_sync", lambda _event_id: False)
    monkeypatch.setattr(pod_launch, "load_event_time_sync", lambda _event_id: event_time)
    all_confirmed = Attendance(confirmed=("Finkel",) * 16)
    monkeypatch.setattr(pod_launch, "attendance_for_event_sync", lambda _event_id: all_confirmed)
    monkeypatch.setattr(pod_launch, "cancel_release", lambda _bot, _event_id: None)
    monkeypatch.setattr(pod_launch, "_post_early_open_notice", lambda _bot, _event_id, body: _record(posted, body))
    monkeypatch.setattr(pod_launch, "release_attendance_hold", lambda _bot, held: _release(released, held))

    asyncio.run(pod_launch.release_hold_if_settled(None, event_id))
    asyncio.run(pod_launch.release_hold_if_settled(None, event_id))

    assert (released == [event_id]) is opens
    assert len(posted) == notices


@pytest.mark.parametrize("opened_by, user_id, allowed", [("11", 11, True), ("11", 22, False), (None, 22, False)])
def test_the_player_who_scheduled_a_pod_can_open_its_tables(
    session, scheduled_signal, monkeypatch, opened_by, user_id, allowed,
):
    scheduled_signal.event_id = _pod_starting_in(session, minutes=8).id
    scheduled_signal.opened_by = opened_by
    session.flush()
    monkeypatch.setattr(pod_launch, "SessionLocal", _session_factory(session))
    monkeypatch.setattr(pod_hold_view, "is_pod_organizer", _not_an_organizer)

    result = asyncio.run(can_open_tables(None, SimpleNamespace(id=user_id), scheduled_signal.event_id))

    assert result is allowed


def test_confirming_stamps_a_member_who_was_already_yes(session, scheduled_signal):
    set_rsvp(session, MESSAGE_ID, "u1", "Finkel", pod_signals.RSVP_YES)

    set_rsvp(session, MESSAGE_ID, "u1", "Finkel", pod_signals.RSVP_YES, confirming=True)

    member = session.query(PodSignalMember).filter_by(discord_user_id="u1").one()
    assert member.confirmed_at is not None
    assert member.rsvp == pod_signals.RSVP_YES


def test_confirming_from_maybe_lands_in_confirmed_not_yes(session, scheduled_signal):
    set_rsvp(session, MESSAGE_ID, "u2", "LSV", pod_signals.RSVP_MAYBE)

    set_rsvp(session, MESSAGE_ID, "u2", "LSV", pod_signals.RSVP_YES, confirming=True)

    member = session.query(PodSignalMember).filter_by(discord_user_id="u2").one()
    assert member.confirmed_at is not None
    assert member.rsvp == pod_signals.RSVP_YES


@pytest.mark.parametrize("minutes, stamped", [(90, True), (-1, False)])
def test_a_confirmation_is_refused_once_the_pod_has_started(session, scheduled_signal, minutes, stamped):
    scheduled_signal.event_id = _pod_starting_in(session, minutes=minutes).id
    set_rsvp(session, MESSAGE_ID, "u1", "Finkel", pod_signals.RSVP_YES)

    result = set_rsvp(session, MESSAGE_ID, "u1", "Finkel", pod_signals.RSVP_YES, confirming=True)

    member = session.query(PodSignalMember).filter_by(discord_user_id="u1").one()
    assert (member.confirmed_at is not None) is stamped
    assert result.started is (not stamped)


@pytest.mark.parametrize("confirming, state", [(False, pod_signals.RSVP_YES), (True, "confirm")])
def test_reminder_yes_seat_carries_the_confirm_state_when_asked(confirming, state):
    view = build_reminder_view("evt-1", confirming)

    ids = [item.item.custom_id for item in view.children if hasattr(item, "item")]
    seats = [custom_id for custom_id in ids if custom_id.startswith("podreminderrsvp:")]
    assert seats == [f"podreminderrsvp:{state}:evt-1", "podreminderrsvp:no:evt-1"]


@pytest.mark.parametrize("minutes_out, closed", [(5, False), (-5, True)])
def test_the_roster_card_closes_its_seats_at_the_start_time(minutes_out, closed):
    event_time = datetime.now(timezone.utc) + timedelta(minutes=minutes_out)

    view = reminder._build_reminder_view("evt-1", event_time)

    buttons = [item.item for item in view.children if hasattr(item, "item")]
    seats = [button for button in buttons if button.custom_id.startswith("podreminderrsvp:")]
    assert [seat.disabled for seat in seats] == [closed, closed]


@pytest.mark.parametrize("is_split, offered", [(False, True), (True, False)])
def test_a_split_pod_has_no_open_tables_button(monkeypatch, is_split, offered):
    monkeypatch.setitem(pod_active.ATTENDANCE_HOLDS, "evt-1", False)

    view = build_reminder_view("evt-1", confirming=True, is_split=is_split)

    ids = [item.item.custom_id for item in view.children if hasattr(item, "item")]
    assert ("podopentables:evt-1" in ids) is offered


@pytest.mark.parametrize("messages, buried", [(0, False), (9, False), (10, True), (25, True)])
def test_card_counts_as_buried_only_after_enough_was_said(messages, buried):
    counter = BuriedCardCounter()
    counter.posted(4242)

    for _ in range(messages):
        counter.note(4242)

    assert counter.is_buried(4242) is buried


def test_an_unseen_thread_is_never_treated_as_buried():
    counter = BuriedCardCounter()

    counter.note(777)

    assert counter.is_buried(777) is False


def test_a_long_column_stays_inside_the_discord_field_limit():
    names = tuple("W" * 32 + str(i) for i in range(40))
    attendance = Attendance(confirmed=names[:8], maybe=names[8:])

    embed = discord.Embed()
    add_table_plan_fields(embed, attendance, plan_tables(attendance.expected))

    assert all(len(field.value) <= FIELD_VALUE_LIMIT for field in embed.fields)
    assert embed.fields[-1].value.endswith("+5 more")


def test_confirmed_players_fill_the_first_table_before_anyone_unconfirmed():
    confirmed = tuple(HALL_OF_FAME[:4])
    attendance = Attendance(confirmed=confirmed, yes=tuple(f"Unconfirmed{i}" for i in range(9)))

    embed = discord.Embed()
    add_table_plan_fields(embed, attendance, plan_tables(attendance.expected))

    first_table = embed.fields[0].value
    assert all(name in first_table for name in confirmed)
    assert "Unconfirmed" not in embed.fields[0].value.split(confirmed[-1])[0]


def test_the_eleventh_player_is_shown_waiting_instead_of_dropped():
    names = tuple(f"Player{i}" for i in range(11))
    attendance = Attendance(confirmed=names)

    embed = discord.Embed()
    add_table_plan_fields(embed, attendance, plan_tables(attendance.expected))

    rendered = " ".join(field.value for field in embed.fields)
    assert all(name in rendered for name in names)
    assert names[10] in embed.fields[-1].value


@pytest.mark.parametrize("minutes_out, expect_job", [(120, True), (50, True), (8, False)])
def test_a_late_born_pod_still_gets_its_roster_card(minutes_out, expect_job):
    scheduler = _RecordingScheduler()
    event_time = datetime.now(timezone.utc) + timedelta(minutes=minutes_out)

    reminder.schedule_roster_reminder(scheduler, "EVT", event_time)

    assert bool(scheduler.added) is expect_job


class _RecordingScheduler:
    def __init__(self) -> None:
        self.added: list[datetime] = []

    def add_job(self, _func, _trigger, run_date, **_kwargs) -> None:
        self.added.append(run_date)

    def remove_job(self, _job_id) -> None:
        pass


@pytest.mark.parametrize("minutes, confirms", [(30, True), (300, False)])
def test_saying_yes_confirms_only_once_the_draft_is_within_the_hour(
    session, scheduled_signal, minutes, confirms,
):
    scheduled_signal.event_id = _pod_starting_in(session, minutes=minutes).id
    set_rsvp(session, MESSAGE_ID, "u9", "Finkel", pod_signals.RSVP_YES)

    member = session.query(PodSignalMember).filter_by(discord_user_id="u9").one()
    assert (member.confirmed_at is not None) is confirms


def test_dropping_to_maybe_gives_the_confirmation_back(session, scheduled_signal):
    scheduled_signal.event_id = _pod_starting_in(session, minutes=30).id
    set_rsvp(session, MESSAGE_ID, "u11", "Reid", pod_signals.RSVP_YES, confirming=True)

    set_rsvp(session, MESSAGE_ID, "u11", "Reid", pod_signals.RSVP_MAYBE)

    member = session.query(PodSignalMember).filter_by(discord_user_id="u11").one()
    assert member.confirmed_at is None


def test_a_split_hands_over_the_dealt_players_and_the_maybes_separately(
    session, scheduled_signal, monkeypatch,
):
    """A handover that quietly moves nothing leaves a player on two rosters or on none."""
    monkeypatch.setattr(pod_staging, "SessionLocal", _session_factory(session))
    scheduled_signal.event_id = _pod_starting_in(session, minutes=10).id
    dealt, maybe = HALL_OF_FAME[0], HALL_OF_FAME[1]
    set_rsvp(session, MESSAGE_ID, "u20", dealt, pod_signals.RSVP_YES, confirming=True)
    set_rsvp(session, MESSAGE_ID, "u21", maybe, pod_signals.RSVP_MAYBE)
    session.flush()
    handed = [Signup("u20", dealt, True), Signup("u21", maybe, False)]

    moved = pod_staging.hand_over_members_sync(scheduled_signal.event_id, handed)
    left_after_deal = [row.display_name for row in session.query(PodSignalMember).all()]
    filled = pod_staging.hand_over_maybes_sync(scheduled_signal.event_id, handed)

    assert (moved, left_after_deal, filled, session.query(PodSignalMember).count()) == (
        1, [maybe], 1, 0,
    )


def test_turning_up_in_the_lobby_confirms_a_seat(session, scheduled_signal, monkeypatch):
    monkeypatch.setattr(pod_confirm, "SessionLocal", _session_factory(session))
    scheduled_signal.event_id = _pod_starting_in(session, minutes=300).id
    set_rsvp(session, MESSAGE_ID, "u12", "Chapin", pod_signals.RSVP_YES)
    session.flush()

    stamped = confirm_present_players_sync(scheduled_signal.event_id, ["u12", "u-not-signed-up"])

    member = session.query(PodSignalMember).filter_by(discord_user_id="u12").one()
    assert (stamped, member.confirmed_at is not None) == (1, True)


def test_a_player_who_pressed_leave_is_not_confirmed_by_a_lobby_that_still_lists_them(
    session, scheduled_signal, monkeypatch,
):
    monkeypatch.setattr(pod_confirm, "SessionLocal", _session_factory(session))
    scheduled_signal.event_id = _pod_starting_in(session, minutes=300).id
    set_rsvp(session, MESSAGE_ID, "u12", "Chapin", pod_signals.RSVP_YES)
    set_rsvp(session, MESSAGE_ID, "u12", "Chapin", pod_signals.RSVP_NO)
    session.flush()

    stamped = confirm_present_players_sync(scheduled_signal.event_id, ["u12"])

    member = session.query(PodSignalMember).filter_by(discord_user_id="u12").one()
    assert (stamped, member.rsvp, member.confirmed_at) == (0, pod_signals.RSVP_NO, None)


def test_a_confirmation_clashes_only_with_a_pod_at_the_same_hour(session, scheduled_signal, monkeypatch):
    monkeypatch.setattr(pod_confirm, "SessionLocal", _session_factory(session))
    confirmed = _pod_starting_in(session, minutes=30)
    scheduled_signal.event_id = confirmed.id
    set_rsvp(session, MESSAGE_ID, "u13", "Nassif", pod_signals.RSVP_YES, confirming=True)
    same_hour = _pod_signed_up_for(session, "u13", minutes=60, message_id="9102")
    _pod_signed_up_for(session, "u13", minutes=1500, message_id="9103")

    clashing = pod_confirm.clashing_signups_sync(confirmed.id, "u13")

    assert [(pod.event_id, pod.card_message_id) for pod in clashing] == [(same_hour.id, "9102")]


def test_a_pod_already_drafting_is_not_a_clash(session, scheduled_signal, monkeypatch):
    monkeypatch.setattr(pod_confirm, "SessionLocal", _session_factory(session))
    confirmed = _pod_starting_in(session, minutes=30)
    scheduled_signal.event_id = confirmed.id
    set_rsvp(session, MESSAGE_ID, "u14", "Duke", pod_signals.RSVP_YES, confirming=True)
    _pod_signed_up_for(session, "u14", minutes=60, message_id="9104", socket_status="connected")

    clashing = pod_confirm.clashing_signups_sync(confirmed.id, "u14")

    assert clashing == []


def test_confirming_a_split_table_drops_the_player_from_its_sibling(session):
    """A Yes on one table of a split takes the player off its siblings."""
    start = datetime.now(timezone.utc) + timedelta(minutes=10)
    pod_one = _split_sibling(session, "Early Pod 1", start, message_id="7001")
    pod_two = _split_sibling(session, "Early Pod 2", start, message_id="7002")
    set_rsvp(session, "7001", "u30", "Finkel", pod_signals.RSVP_YES, confirming=True)

    set_rsvp(session, "7002", "u30", "Finkel", pod_signals.RSVP_YES, confirming=True)

    on_pod_one = _member_count(session, pod_one.id, "u30")
    on_pod_two = _member_count(session, pod_two.id, "u30")
    assert (on_pod_one, on_pod_two) == (0, 1)


def test_deadline_turns_every_maybe_into_no(session, monkeypatch):
    monkeypatch.setattr(pod_confirm, "SessionLocal", _session_factory(session))
    event = _split_sibling(session, "👑 HOB Set Championship", datetime.now(timezone.utc), message_id="555")
    signal = session.query(PodSignal).filter(PodSignal.event_id == event.id).one()
    answers = {"u1": pod_signals.RSVP_YES, "u2": pod_signals.RSVP_MAYBE, "u3": pod_signals.RSVP_MAYBE}
    for user_id, rsvp in answers.items():
        session.add(PodSignalMember(signal_id=signal.id, discord_user_id=user_id, display_name=user_id, rsvp=rsvp))
    session.flush()

    declined = pod_confirm.decline_maybes_sync(event.id)

    members = session.query(PodSignalMember).filter(PodSignalMember.signal_id == signal.id).all()
    assert declined == 2
    assert {member.discord_user_id: member.rsvp for member in members} == {
        "u1": pod_signals.RSVP_YES, "u2": pod_signals.RSVP_NO, "u3": pod_signals.RSVP_NO,
    }


def _split_sibling(session, name: str, start: datetime, *, message_id: str) -> PodDraftEvent:
    event = PodDraftEvent(
        name=name, set_code="HOB", discord_thread_id=message_id,
        draftmancer_session=f"llu-{message_id}", socket_status="pending",
        event_date=start.date(), event_time=start,
    )
    session.add(event)
    session.flush()
    signal = PodSignal(
        kind=pod_signals.KIND_SCHEDULED, bucket=pod_signals.SCHEDULED_BUCKET,
        guild_id="1", channel_id="2", message_id=message_id,
        signal_date=start.date(), slot_time=start, status=pod_signals.STATUS_FIRED,
        event_id=event.id,
    )
    session.add(signal)
    session.flush()
    return event


def _member_count(session, event_id: str, discord_user_id: str) -> int:
    return (
        session.query(PodSignalMember)
        .join(PodSignal, PodSignal.id == PodSignalMember.signal_id)
        .filter(PodSignal.event_id == event_id, PodSignalMember.discord_user_id == discord_user_id)
        .count()
    )


async def _not_an_organizer(_bot, _user) -> bool:
    return False


def _pod_starting_in(session, *, minutes: int) -> PodDraftEvent:
    event = PodDraftEvent(
        name=f"Pod in {minutes}", set_code="CUBE", discord_thread_id="77",
        draftmancer_session=f"llu-{minutes}", socket_status="pending",
        event_date=datetime.now(SCHEDULE_TZ).date(),
        event_time=datetime.now(timezone.utc) + timedelta(minutes=minutes),
    )
    session.add(event)
    session.flush()
    return event


def _pod_signed_up_for(
    session, discord_user_id: str, *, minutes: int, message_id: str, socket_status: str = "pending",
) -> PodDraftEvent:
    event = _pod_starting_in(session, minutes=minutes)
    event.socket_status = socket_status
    signal = PodSignal(
        kind=pod_signals.KIND_SCHEDULED,
        bucket=pod_signals.SCHEDULED_BUCKET,
        guild_id="1",
        channel_id="2",
        message_id=message_id,
        signal_date=datetime.now(SCHEDULE_TZ).date(),
        slot_time=event.event_time,
        status=pod_signals.STATUS_FIRED,
        event_id=event.id,
    )
    session.add(signal)
    session.flush()
    session.add(PodSignalMember(
        signal_id=signal.id, discord_user_id=discord_user_id, display_name="Nassif",
        rsvp=pod_signals.RSVP_YES,
    ))
    session.flush()
    return event


def _signal_with_members(session, message_id, members):
    event = _pod_starting_in(session, minutes=30)
    signal = PodSignal(
        kind=pod_signals.KIND_SCHEDULED, bucket=pod_signals.SCHEDULED_BUCKET,
        guild_id="1", channel_id="2", message_id=message_id,
        signal_date=datetime.now(SCHEDULE_TZ).date(), slot_time=event.event_time,
        status=pod_signals.STATUS_FIRED, event_id=event.id,
    )
    session.add(signal)
    session.flush()
    base = datetime.now(timezone.utc)
    for offset, (discord_id, name) in enumerate(members):
        stamp = base + timedelta(seconds=offset)
        session.add(PodSignalMember(
            signal_id=signal.id, discord_user_id=discord_id, display_name=name,
            rsvp=pod_signals.RSVP_YES, created_at=stamp, confirmed_at=stamp,
        ))
    session.flush()
    return event


def test_a_featured_player_leads_the_roster_into_table_one(session, monkeypatch):
    monkeypatch.setattr(pod_staging, "SessionLocal", _session_factory(session))
    event = _signal_with_members(session, "8100", [("u1", "Finkel"), ("u2", "LSV"), ("u3", "Reid")])

    pod_staging.pin_to_table_one_sync(event.id, ["u3"])

    roster = pod_staging.confirmed_first_roster_sync(event.id)
    assert [signup.discord_id for signup in roster] == ["u3", "u1", "u2"]


def test_a_feature_survives_a_re_rsvp(session, monkeypatch):
    monkeypatch.setattr(pod_staging, "SessionLocal", _session_factory(session))
    event = _signal_with_members(session, "8101", [("u1", "Finkel"), ("u2", "LSV")])
    pod_staging.pin_to_table_one_sync(event.id, ["u2"])

    set_rsvp(session, "8101", "u2", "LSV", pod_signals.RSVP_YES)

    roster = pod_staging.confirmed_first_roster_sync(event.id)
    assert roster[0].discord_id == "u2"


def test_the_card_and_the_release_both_seat_in_shuffled_order(session, monkeypatch):
    for module in (pod_staging, pod_confirm, reminder):
        monkeypatch.setattr(module, "SessionLocal", _session_factory(session))
    monkeypatch.setattr(pod_active, "SEAT_SHUFFLES", {})
    event = _signal_with_members(session, "8102", [("u1", "Finkel"), ("u2", "LSV"), ("u3", "Reid")])

    pod_active.set_seat_shuffle(event.id, ["u3", "u1", "u2"])

    card_rosters = reminder.signal_rsvp_rosters_sync(event.id).names
    assert card_rosters[pod_confirm.CONFIRMED] == ["Reid", "Finkel", "LSV"]
    assert list(pod_confirm.attendance_for_event_sync(event.id).confirmed) == ["Reid", "Finkel", "LSV"]
    released = pod_staging.confirmed_first_roster_sync(event.id)
    assert [signup.discord_id for signup in released] == ["u3", "u1", "u2"]


def test_players_carried_over_together_keep_their_own_place_in_signup_order(session, scheduled_signal, monkeypatch):
    monkeypatch.setattr(pod_launch, "SessionLocal", _session_factory(session))
    players = [(f"u{index}", name) for index, name in enumerate(HALL_OF_FAME)]

    pod_launch.seed_members_sync(scheduled_signal.id, players, pod_signals.RSVP_YES)

    stamps = dict(session.execute(
        select(PodSignalMember.discord_user_id, PodSignalMember.created_at)
        .where(PodSignalMember.signal_id == scheduled_signal.id)
    ).all())
    ordered = [stamps[discord_id] for discord_id, _name in players]
    assert ordered == sorted(set(ordered))


def test_practice_role_holders_take_table_one_on_the_card_and_the_release(session, monkeypatch):
    for module in (pod_staging, pod_confirm, reminder):
        monkeypatch.setattr(module, "SessionLocal", _session_factory(session))
    monkeypatch.setattr(pod_active, "_ROLE_HOLDERS_HOOK", lambda role_name: frozenset({"u3"}))
    event = _signal_with_members(session, "8103", [("u1", "Finkel"), ("u2", "LSV"), ("u3", "Reid")])
    event.name = "TRK Dec 12 Early ALC Practice"
    event.set_code = "TRK"
    event.event_time = datetime(2026, 12, 12, 14, 0, tzinfo=SCHEDULE_TZ)
    session.flush()

    card = reminder.signal_rsvp_rosters_sync(event.id)
    attendance = pod_confirm.attendance_for_event_sync(event.id)
    released = pod_staging.confirmed_first_roster_sync(event.id)

    assert card.names[pod_confirm.CONFIRMED] == ["Reid", "Finkel", "LSV"]
    assert list(attendance.confirmed) == ["Reid", "Finkel", "LSV"]
    assert [signup.discord_id for signup in released] == ["u3", "u1", "u2"]


@pytest.mark.parametrize("signed, confirmed", [
    (13, 13), (13, 8), (20, 12), (20, 20), (12, 6), (11, 11), (6, 4), (8, 0),
])
def test_the_card_draws_what_the_release_deals(signed, confirmed):
    """One planner, two surfaces. They read the same TablePlan, so a player counting seats on the card is
    counting the seats that open."""
    attendance = Attendance(
        confirmed=tuple(f"c{i}" for i in range(confirmed)),
        yes=tuple(f"u{i}" for i in range(signed - confirmed)),
    )
    roster = (
        [Signup(f"c{i}", f"c{i}", True) for i in range(confirmed)]
        + [Signup(f"u{i}", f"u{i}", False) for i in range(signed - confirmed)]
    )

    plan = seating_plan(attendance)
    groups = deal_into_plan([signup for signup in roster if signup.confirmed], plan)

    assert [table.seated for table in plan.tables] == [len(group) for group in groups]
    assert sum(len(group) for group in groups) + plan.waiting == confirmed


@pytest.mark.parametrize("confirmed, qualified, tables, waiting", [
    (5, 3, [(5, 8, True)], 0),
    (13, 6, [(8, 8, True)], 5),
    (13, 13, [(8, 8, True)], 5),
    (14, 6, [(8, 8, True), (6, 6, False)], 0),
    (18, 11, [(8, 8, True), (10, 10, False)], 0),
    (18, 12, [(8, 8, True), (8, 8, True)], 2),
    (22, 12, [(8, 8, True), (8, 8, True), (6, 6, False)], 0),
])
def test_a_practice_pod_seats_tables_of_eight_and_overflows_into_normal_pods(confirmed, qualified, tables, waiting):
    names = tuple(f"c{i}" for i in range(confirmed))
    attendance = Attendance(confirmed=names, qualified=frozenset(names[:qualified]), practice=True)

    plan = seating_plan(attendance)

    assert [(table.seated, table.capacity, table.practice) for table in plan.tables] == tables
    assert plan.waiting == waiting


async def _record(sink: list, value) -> None:
    sink.append(value)


async def _release(sink: list, event_id: str) -> None:
    pod_active.ATTENDANCE_HOLDS[event_id] = False
    sink.append(event_id)
