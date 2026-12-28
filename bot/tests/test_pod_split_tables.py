import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from bot.commands.test_group import HALL_OF_FAME
from bot.models import PodDraftEvent, PodSignal, PodSignalMember
from bot.services import pod_active, pod_launch, pod_signals, pod_staging
from bot.services.pod_schedule import SCHEDULE_TZ
from bot.services.pod_slot import regular_pod_display_name
from bot.services.pod_staging import (
    Signup,
    claim_seated_players_sync,
    numbered_pod_name,
    signup_tables_sync,
    table_for_rsvp_sync,
    take_open_normal_seat_sync,
    take_seat_sync,
)


TABLE_1 = "split-table-1"
TABLE_2 = "split-table-2"
LATE_PRESS = "900"


def _session_factory(session):
    class _Ctx:
        def __enter__(self):
            return session

        def __exit__(self, *exc):
            return False

    return lambda: _Ctx()


@pytest.fixture
def split_pod(session, monkeypatch):
    starts_at = datetime.now(timezone.utc) + timedelta(minutes=5)
    _split(session, monkeypatch, starts_at, "FRA", {TABLE_1: "FRA Early Pod 1", TABLE_2: "FRA Early Pod 2"})


@pytest.fixture
def split_practice(session, monkeypatch):
    starts_at = datetime(2026, 12, 28, 19, 0, tzinfo=timezone.utc)
    overflow = numbered_pod_name(regular_pod_display_name("TRK", starts_at), 2)
    _split(session, monkeypatch, starts_at, "TRK", {TABLE_1: "TRK Dec 28 Early ALC Practice 1", TABLE_2: overflow})


def _split(
    session, monkeypatch, starts_at: datetime, set_code: str, table_names: dict[str, str],
    seated: dict[str, int] | None = None,
) -> None:
    monkeypatch.setattr(pod_staging, "SessionLocal", _session_factory(session))
    seated = seated or {TABLE_1: 8, TABLE_2: 6}
    names = iter(HALL_OF_FAME)
    for index, (event_id, count) in enumerate(seated.items(), start=1):
        session.add(PodDraftEvent(
            id=event_id, set_code=set_code, name=table_names[event_id], event_time=starts_at,
            event_date=starts_at.date(), discord_thread_id=str(index), socket_status="reminded",
            draftmancer_session=f"LLU-SPLIT-{index}",
        ))
        signal = PodSignal(
            kind=pod_signals.KIND_SCHEDULED, bucket=pod_signals.SCHEDULED_BUCKET,
            guild_id="1", channel_id="2", message_id=f"m{index}",
            signal_date=datetime.now(SCHEDULE_TZ).date(), status=pod_signals.STATUS_FIRED,
            event_id=event_id,
        )
        session.add(signal)
        session.flush()
        for seat in range(count):
            session.add(PodSignalMember(
                signal_id=signal.id, discord_user_id=f"{index}{seat:02d}", display_name=next(names),
                rsvp=pod_signals.RSVP_YES, confirmed_at=starts_at,
            ))
    session.commit()


def _tables_holding(session, discord_id: str) -> list[str]:
    session.expire_all()
    return list(session.execute(
        select(PodSignal.event_id)
        .join(PodSignalMember, PodSignalMember.signal_id == PodSignal.id)
        .where(PodSignalMember.discord_user_id == discord_id)
    ).scalars())


def test_a_late_yes_on_the_full_table_goes_to_the_table_short_of_players(split_pod):
    assert table_for_rsvp_sync(TABLE_1, LATE_PRESS, pod_signals.RSVP_YES) == TABLE_2


def test_a_player_seated_in_another_table_room_moves_to_that_table(session, split_pod):
    stray = "100"

    claimed_from = claim_seated_players_sync(TABLE_2, [stray])

    assert claimed_from == [TABLE_1]
    assert _tables_holding(session, stray) == [TABLE_2]


def test_a_press_on_the_old_practice_card_keeps_the_player_on_their_overflow_table(split_practice):
    seated_on_table_2 = "200"

    assert table_for_rsvp_sync(TABLE_1, seated_on_table_2, pod_signals.RSVP_YES) == TABLE_2


@pytest.mark.parametrize("asked_from", [TABLE_1, TABLE_2])
def test_every_table_of_a_split_practice_knows_the_others(split_practice, asked_from):
    tables = signup_tables_sync(asked_from)

    assert [table.event_id for table in tables] == [TABLE_1, TABLE_2]


def test_a_late_player_joins_the_last_practice_table_once_both_are_full(session, monkeypatch):
    starts_at = datetime(2026, 12, 28, 19, 0, tzinfo=timezone.utc)
    names = {TABLE_1: "TRK Dec 28 Early ALC Practice 1", TABLE_2: "TRK Dec 28 Early ALC Practice 2"}
    _split(session, monkeypatch, starts_at, "TRK", names, seated={TABLE_1: 8, TABLE_2: 8})

    assert table_for_rsvp_sync(TABLE_1, LATE_PRESS, pod_signals.RSVP_YES) == TABLE_2


def test_a_late_qualified_player_takes_a_seat_at_the_alc_table_until_the_seats_are_final(
    session, split_practice, monkeypatch,
):
    on_the_normal_table = "200"
    qualified = frozenset({on_the_normal_table, "100", "101"})
    monkeypatch.setattr(pod_staging, "qualified_ids_for_event", lambda *_: qualified)
    can_change = {TABLE_1: False}
    monkeypatch.setattr(pod_active, "practice_seats_can_change", lambda event_id: can_change[event_id])

    after_the_start = table_for_rsvp_sync(TABLE_1, on_the_normal_table, pod_signals.RSVP_YES)
    can_change[TABLE_1] = True
    before_the_start = table_for_rsvp_sync(TABLE_1, on_the_normal_table, pod_signals.RSVP_YES)

    assert (after_the_start, before_the_start) == (TABLE_2, TABLE_1)
    assert _tables_holding(session, on_the_normal_table) == [TABLE_1]


def test_a_confirm_refused_after_the_start_moves_nobody_but_join_draft_still_does(
    session, split_practice, monkeypatch,
):
    on_the_normal_table = "200"
    monkeypatch.setattr(pod_staging, "qualified_ids_for_event", lambda *_: frozenset({on_the_normal_table}))
    monkeypatch.setattr(pod_active, "practice_seats_can_change", lambda event_id: event_id == TABLE_1)
    monkeypatch.setattr(pod_active, "open_lobby_is_past_its_start", lambda _event_id: True)

    confirmed_at = table_for_rsvp_sync(TABLE_1, on_the_normal_table, pod_signals.RSVP_YES)
    tables_after_confirm = _tables_holding(session, on_the_normal_table)
    joined_at = take_seat_sync("LLU-SPLIT-2", on_the_normal_table, HALL_OF_FAME[8])

    assert (confirmed_at, tables_after_confirm) == (TABLE_2, [TABLE_2])
    assert joined_at.pod.event_id == TABLE_1


def test_a_waitlisted_player_can_take_an_open_seat_at_the_normal_table(session, split_practice):
    waitlisted = "107"

    offer = take_open_normal_seat_sync(TABLE_1, waitlisted)

    assert offer.pod.event_id == TABLE_2
    assert _tables_holding(session, waitlisted) == [TABLE_2]


@pytest.mark.parametrize("confirmed, seated, waitlist", [(False, 9, 0), (True, 8, 1)])
def test_nobody_waits_in_line_when_no_player_confirmed(monkeypatch, confirmed, seated, waitlist):
    roster = [(str(number), HALL_OF_FAME[number]) for number in range(9)]
    signups = [Signup(discord_id, name, confirmed) for discord_id, name in roster]
    monkeypatch.setattr(pod_launch, "maybe_roster_for_event_sync", lambda _event_id: [])
    monkeypatch.setattr(pod_launch, "confirmed_first_roster_sync", lambda _event_id: signups)

    rosters = asyncio.run(pod_launch._lobby_rosters("evt", roster, single_table=False, practice=True))

    assert (len(rosters.seated), len(rosters.waitlist)) == (seated, waitlist)
