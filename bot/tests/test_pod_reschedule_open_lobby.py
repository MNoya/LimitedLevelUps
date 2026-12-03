import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from bot.models import PodDraftEvent
from bot.services import pod_launch
from bot.services.pod_active import ACTIVE_POD_MANAGERS
from bot.services.pod_schedule import SCHEDULE_TZ


def test_an_open_lobby_moved_an_hour_out_closes_and_waits_for_its_new_open(session, monkeypatch):
    monkeypatch.setattr(pod_launch, "SessionLocal", _session_factory(session))
    event = _open_pod(session)
    manager = _FakeManager(event.event_time)
    monkeypatch.setitem(ACTIVE_POD_MANAGERS, event.id, manager)
    new_time = event.event_time + timedelta(hours=1)

    asyncio.run(pod_launch.close_lobby_for_new_time(SimpleNamespace(pod_scheduler=None), event.id, new_time))

    session.refresh(event)
    assert (manager.abandoned, event.socket_status, event.draftmancer_session != "llu-old") == (True, "pending", True)


def test_a_lobby_moved_inside_its_open_window_stays_open_on_the_new_start(session, monkeypatch):
    monkeypatch.setattr(pod_launch, "SessionLocal", _session_factory(session))
    event = _open_pod(session)
    manager = _FakeManager(event.event_time)
    monkeypatch.setitem(ACTIVE_POD_MANAGERS, event.id, manager)
    new_time = event.event_time + timedelta(minutes=2)

    asyncio.run(pod_launch.close_lobby_for_new_time(SimpleNamespace(pod_scheduler=None), event.id, new_time))

    session.refresh(event)
    assert (manager.abandoned, manager.scheduled_start, event.socket_status) == (False, new_time, "connected")


class _FakeManager:
    def __init__(self, scheduled_start: datetime) -> None:
        self.drafting = False
        self.draft_complete = False
        self.scheduled_start = scheduled_start
        self.abandoned = False

    async def abandon_session(self) -> None:
        self.abandoned = True


def _open_pod(session) -> PodDraftEvent:
    event = PodDraftEvent(
        name="DSK Bonus Pod", set_code="DSK", discord_thread_id="77",
        draftmancer_session="llu-old", socket_status="connected",
        event_date=datetime.now(SCHEDULE_TZ).date(),
        event_time=datetime.now(timezone.utc) + timedelta(minutes=5),
    )
    session.add(event)
    session.flush()
    return event


def _session_factory(session):
    class _Ctx:
        def __enter__(self):
            return session

        def __exit__(self, *exc):
            return False

    return lambda: _Ctx()
