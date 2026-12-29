from datetime import date, datetime, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from bot.commands.test_group import HALL_OF_FAME
from bot.models import Player, PodDraftEvent, PodSignal, PodSignalMember
from bot.services import pod_signals
from bot.services.pod_seat_link import link_signed_up_seats_sync

EVENT_ID = "evt"
NAME = HALL_OF_FAME[0].split()[-1]
SEAT = f"{NAME}#12345"


def test_a_signed_up_seat_links_to_its_player(session):
    _seed_pod(session, [("1", NAME, pod_signals.RSVP_YES)])

    link_signed_up_seats_sync(EVENT_ID, [SEAT], _guild(("1", NAME)))

    player = session.execute(select(Player)).scalar_one()
    assert (player.discord_id, player.arena_name) == ("1", SEAT)


@pytest.mark.parametrize("signups, seats", [
    ([], [SEAT]),
    ([("1", NAME, pod_signals.RSVP_NO)], [SEAT]),
    ([("1", f"Someone ({NAME}) Else", pod_signals.RSVP_YES)], [SEAT]),
    ([("1", NAME, pod_signals.RSVP_YES), ("2", NAME, pod_signals.RSVP_YES)], [SEAT]),
    ([("1", NAME, pod_signals.RSVP_YES)], [SEAT, f"{NAME}#99999"]),
    ([("1", NAME, pod_signals.RSVP_YES)], [NAME]),
], ids=["not signed up", "declined", "partial name", "two signups", "two seats", "no arena number"])
def test_an_uncertain_match_links_nobody(session, signups, seats):
    _seed_pod(session, signups)

    link_signed_up_seats_sync(EVENT_ID, seats, _guild(("1", NAME), ("2", NAME)))

    assert session.execute(select(Player)).first() is None


def _seed_pod(session, signups):
    starts_at = datetime(2026, 12, 29, 14, 0, tzinfo=timezone.utc)
    session.add(PodDraftEvent(
        id=EVENT_ID, name="TRK Dec 29", set_code="TRK", event_time=starts_at, event_date=starts_at.date(),
        discord_thread_id="1", socket_status="reminded", draftmancer_session="LLU-LINK",
    ))
    session.flush()
    signal = PodSignal(
        kind=pod_signals.KIND_SCHEDULED, bucket=pod_signals.SCHEDULED_BUCKET, guild_id="1", channel_id="2",
        message_id="m", signal_date=date(2026, 12, 29), status=pod_signals.STATUS_FIRED, event_id=EVENT_ID,
    )
    session.add(signal)
    session.flush()
    for discord_id, name, rsvp in signups:
        session.add(PodSignalMember(signal_id=signal.id, discord_user_id=discord_id, display_name=name, rsvp=rsvp))
    session.commit()


def _guild(*members):
    by_id = {
        int(discord_id): SimpleNamespace(name=name.lower(), display_name=name, avatar=None)
        for discord_id, name in members
    }
    return SimpleNamespace(get_member=by_id.get)
