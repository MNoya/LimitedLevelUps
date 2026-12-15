from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest

from bot.config import settings
from bot.tasks.pod_underfill import _arm_underfill_beats, _nudge_ping_roles, claim_slot_ping


ET = ZoneInfo("America/New_York")
WEDNESDAY_LATE = datetime(2026, 6, 24, 21, 0, tzinfo=ET)
WEDNESDAY_BONUS = datetime(2026, 6, 24, 17, 0, tzinfo=ET)
WEDNESDAY_NEAR_LATE = datetime(2026, 6, 24, 20, 30, tzinfo=ET)
PRACTICE_LATE = datetime(2026, 12, 8, 21, 0, tzinfo=ET)
FLOOR = 6
AIM = 8


class _Role:
    def __init__(self, name: str) -> None:
        self.name = name


class _Guild:
    def __init__(self, roles: list[_Role]) -> None:
        self.roles = roles


class _Channel:
    def __init__(self, guild: _Guild) -> None:
        self.guild = guild


def _channel(*role_names: str) -> _Channel:
    return _Channel(_Guild([_Role(name) for name in role_names]))


def test_nudge_ping_role_silent_when_check_hour_not_in_ping_set(monkeypatch):
    monkeypatch.setattr(settings, "pod_underfill_ping_hours", "1")

    roles = _nudge_ping_roles(
        _channel("Late Pod"), WEDNESDAY_LATE, "MSH Jun 24 Late Pod", "MSH", 7, FLOOR, AIM, hours_before=3)

    assert roles == []


@pytest.mark.parametrize("count, pings", [
    (3, False),
    (4, True),
    (5, True),
    (6, True),
    (7, True),
    (8, False),
    (9, False),
])
def test_nudge_ping_role_pings_only_close_to_the_number_the_pod_is_chasing(monkeypatch, count, pings):
    monkeypatch.setattr(settings, "pod_underfill_ping_hours", "1")
    monkeypatch.setattr(settings, "pod_underfill_ping_close_gap", 2)

    roles = _nudge_ping_roles(
        _channel("Late Pod"), WEDNESDAY_LATE, "MSH Jun 24 Late Pod", "MSH", count, FLOOR, AIM, hours_before=1)

    assert bool(roles) is pings


@pytest.mark.parametrize("event_time, role_name", [
    (WEDNESDAY_LATE, "Late Pod"),
    (WEDNESDAY_BONUS, "Pod Draft Queue"),
    (WEDNESDAY_NEAR_LATE, "Pod Draft Queue"),
])
def test_nudge_ping_role_resolves_the_role_owning_the_pod_time(monkeypatch, event_time, role_name):
    monkeypatch.setattr(settings, "pod_underfill_ping_hours", "1")

    channel = _channel("Late Pod", "Pod Draft Queue")

    roles = _nudge_ping_roles(channel, event_time, "MSH Jun 24 Pod", "MSH", 7, FLOOR, AIM, hours_before=1)

    assert [role.name for role in roles] == [role_name]


@pytest.mark.parametrize("name, set_code, role_names", [
    ("TRK Dec 8 Late ALC Practice", "TRK", ["ALC Practice"]),
    ("DSK Dec 8 Late Pod", "DSK", ["Late Pod"]),
])
def test_nudge_for_a_practice_pod_pings_only_the_practice_role(monkeypatch, name, set_code, role_names):
    monkeypatch.setattr(settings, "pod_underfill_ping_hours", "1")
    channel = _channel("Late Pod", "ALC Practice")

    roles = _nudge_ping_roles(channel, PRACTICE_LATE, name, set_code, 7, FLOOR, AIM, hours_before=1)

    assert [role.name for role in roles] == role_names


def test_claim_slot_ping_pings_a_shared_slot_once():
    start = datetime.now(timezone.utc) + timedelta(hours=1)
    later = start + timedelta(hours=3)

    first = claim_slot_ping(101, start)
    second = claim_slot_ping(101, start)
    other_slot = claim_slot_ping(101, later)
    other_role = claim_slot_ping(202, start)

    assert (first, second, other_slot, other_role) == (True, False, True, True)


class _FakeScheduler:
    def __init__(self) -> None:
        self.jobs: list[dict] = []
        self.removed: list[str] = []

    def add_job(self, fire, trigger, run_date, args, id, replace_existing):
        self.jobs.append({"id": id, "run_date": run_date, "args": args})

    def remove_job(self, job_id: str) -> None:
        self.removed.append(job_id)


async def _fire(bot, key, hours, resurface):
    pass


@pytest.mark.parametrize(
    ("event_in_h", "created_ago_h", "expected_beats", "expected_catch_up"),
    [
        (5.0, 1.0, [3, 2, 1], None),
        (2.5, 4.0, [2, 1], 3),
        (1.5, 2.5, [1], 2),
        (0.5, 2.0, [], 1),
        (0.5, 0.1, [], None),
    ],
)
def test_arm_underfill_beats_arms_future_beats_and_catches_up_downtime_misses(
    monkeypatch, event_in_h, created_ago_h, expected_beats, expected_catch_up,
):
    monkeypatch.setattr(settings, "pod_underfill_check_hours", "3,2,1")
    scheduler = _FakeScheduler()
    now = datetime.now(timezone.utc)
    event_time = now + timedelta(hours=event_in_h)
    created_at = now - timedelta(hours=created_ago_h)

    _arm_underfill_beats(_bot_with(scheduler), _fire, "sig1", "pod-slot-underfill", event_time, created_at)

    beats = [job["args"][2] for job in scheduler.jobs if "catchup" not in job["id"]]
    catch_ups = [job["args"][2] for job in scheduler.jobs if "catchup" in job["id"]]
    assert beats == expected_beats
    assert catch_ups == ([expected_catch_up] if expected_catch_up is not None else [])


def test_arm_underfill_beats_marks_only_the_min_offset_as_resurface(monkeypatch):
    monkeypatch.setattr(settings, "pod_underfill_check_hours", "3,2,1")
    scheduler = _FakeScheduler()
    now = datetime.now(timezone.utc)

    _arm_underfill_beats(_bot_with(scheduler), _fire, "sig1", "pod-underfill", now + timedelta(hours=5), now)

    resurface_by_hours = {job["args"][2]: job["args"][3] for job in scheduler.jobs}
    assert resurface_by_hours == {3: False, 2: False, 1: True}


def test_arm_underfill_beats_catch_up_carries_the_missed_offset_without_resurfacing(monkeypatch):
    monkeypatch.setattr(settings, "pod_underfill_check_hours", "3,2,1")
    scheduler = _FakeScheduler()
    now = datetime.now(timezone.utc)

    _arm_underfill_beats(
        _bot_with(scheduler), _fire, "sig1", "pod-underfill",
        now + timedelta(minutes=30), now - timedelta(hours=2),
    )

    (catch_up,) = scheduler.jobs
    assert "catchup" in catch_up["id"]
    assert catch_up["args"][2] == 1
    assert catch_up["args"][3] is False


def test_arm_underfill_beats_never_catches_up_a_past_event(monkeypatch):
    monkeypatch.setattr(settings, "pod_underfill_check_hours", "3,2,1")
    scheduler = _FakeScheduler()
    now = datetime.now(timezone.utc)

    _arm_underfill_beats(
        _bot_with(scheduler), _fire, "sig1", "pod-underfill",
        now - timedelta(minutes=5), now - timedelta(hours=6),
    )

    assert scheduler.jobs == []


def _bot_with(scheduler: _FakeScheduler) -> SimpleNamespace:
    return SimpleNamespace(pod_scheduler=scheduler)
