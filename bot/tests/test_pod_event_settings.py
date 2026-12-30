"""The pod setup blob on the event row.

SQLAlchemy does not track in-place mutation of a JSONB column, so a write that reaches into the dict
instead of reassigning it commits nothing and reports no error. This is here to catch that, not to
prove a dict merge merges.
"""
from __future__ import annotations

from datetime import date, datetime, timezone

import pytest

from bot.config import settings
from bot.models import PodDraftEvent
from bot.services import pod_event_settings, pod_format


def _session_factory(session):
    class _Ctx:
        def __enter__(self):
            return session

        def __exit__(self, *exc):
            return False

    return lambda: _Ctx()


@pytest.fixture
def event(session, monkeypatch):
    row = PodDraftEvent(
        event_date=date(2026, 6, 23), event_time=datetime(2026, 6, 23, tzinfo=timezone.utc),
        set_code="MSH", name="MSH Pod Draft 1", draftmancer_session="LLU-MSH-1",
        discord_thread_id="7001", socket_status="pending", current_round=None,
    )
    session.add(row)
    session.commit()
    monkeypatch.setattr("bot.services.pod_event_settings.SessionLocal", _session_factory(session))
    monkeypatch.setattr("bot.services.pod_format.active_set_code", lambda: "MSH")
    return row


def test_settings_survive_the_round_trip_and_leave_the_keys_they_do_not_name(event):
    pod_event_settings.store_sync(event.id, max_players=6)
    pod_event_settings.store_sync(event.id, cards_per_pack=12)
    pod_event_settings.clear_sync(event.id, pod_event_settings.CARDS_PER_PACK)

    stored = pod_event_settings.load_sync(event.id)

    assert stored[pod_event_settings.MAX_PLAYERS] == 6
    assert stored[pod_event_settings.CARDS_PER_PACK] is None
    assert stored[pod_event_settings.PICK_TIMER] == settings.pod_draft_pick_timer


@pytest.mark.parametrize("seatable, seats", [(9, 10), (11, 10), (12, 10), (14, 10)])
def test_a_roster_wider_than_a_table_opens_its_room_at_the_seats_one_session_holds(event, seatable, seats):
    pod_event_settings.size_room_sync(event.id, seatable)

    stored = pod_event_settings.load_sync(event.id)

    assert stored[pod_event_settings.MAX_PLAYERS] == seats


@pytest.mark.parametrize("kind, timer", [
    ("tournament", settings.pod_draft_pick_timer),
    ("mock", settings.mock_draft_pick_timer),
])
def test_an_unset_pick_timer_loads_the_default_for_the_pod_kind(event, session, kind, timer):
    event.kind = kind
    session.commit()

    stored = pod_event_settings.load_sync(event.id)

    assert stored[pod_event_settings.PICK_TIMER] == timer


def test_a_chaos_pod_defaults_to_the_chaos_pick_timer_however_it_was_created(event, session):
    event.set_code = pod_format.CHAOS_CODE
    session.commit()

    stored = pod_event_settings.load_sync(event.id)

    assert stored[pod_event_settings.PICK_TIMER] == pod_format.CHAOS_PICK_TIMER
