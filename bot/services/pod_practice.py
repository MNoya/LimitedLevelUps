from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from bot.services.pod_active import role_holder_ids
from bot.services.pod_format import resolve_format_code
from bot.services.pod_schedule import ALC_PRACTICE_ROLE_NAME, ALC_WEEKEND_POD_START, PACIFIC, SCHEDULE_TZ
from bot.services.pod_signals import SATURDAY, owning_slot_key

SUNDAY = SATURDAY + 1
WEEK_DAYS = 7


@dataclass(frozen=True)
class WeeklyPod:
    format_code: str
    start: time
    timezone: ZoneInfo
    weekdays: tuple[int, ...]

    def start_on(self, day: date) -> datetime | None:
        if day.weekday() not in self.weekdays:
            return None
        return datetime.combine(day, self.start, tzinfo=self.timezone)


@dataclass(frozen=True)
class PracticeRun:
    label: str
    role_name: str
    first_day: date
    last_day: date
    formats: tuple[str, ...]
    every_days: int = 2
    thread_id: int | None = None
    review_forum_name: str | None = None
    weekly_pods: tuple[WeeklyPod, ...] = ()

    def covers(self, day: date) -> bool:
        return self.first_day <= day <= self.last_day

    def format_on(self, day: date) -> str | None:
        if not self.covers(day):
            return None
        offset = (day - self.first_day).days
        if offset % self.every_days:
            return None
        return self.formats[offset // self.every_days % len(self.formats)]

    def weekly_pods_on(self, day: date) -> list[tuple[WeeklyPod, datetime]]:
        if not self.covers(day):
            return []
        due = []
        for pod in self.weekly_pods:
            start = pod.start_on(day)
            if start is not None:
                due.append((pod, start))
        return due

    def next_weekly_pod(self, now: datetime) -> tuple[WeeklyPod, datetime] | None:
        today = now.astimezone(SCHEDULE_TZ).date()
        for offset in range(WEEK_DAYS + 1):
            for pod, start in self.weekly_pods_on(today + timedelta(days=offset)):
                if start > now:
                    return pod, start
        return None


@dataclass(frozen=True)
class PracticeDay:
    run: PracticeRun
    format_code: str


PRACTICE_RUNS: tuple[PracticeRun, ...] = (
    PracticeRun("ALC Practice", ALC_PRACTICE_ROLE_NAME, date(2026, 12, 8), date(2027, 1, 15), ("TRK", "FRA"),
                thread_id=1576715166668562562, review_forum_name="alc-pod-review",
                weekly_pods=(WeeklyPod("FRA", ALC_WEEKEND_POD_START, PACIFIC, (SATURDAY, SUNDAY)),)),
)


def practice_on(day: date) -> PracticeDay | None:
    for run in PRACTICE_RUNS:
        code = run.format_on(day)
        if code is not None:
            return PracticeDay(run, code)
    return None


def weekly_pods_on(day: date) -> list[tuple[PracticeRun, WeeklyPod, datetime]]:
    due = []
    for run in PRACTICE_RUNS:
        for pod, start in run.weekly_pods_on(day):
            due.append((run, pod, start))
    return due


def practice_formats_on(day: date) -> list[str]:
    codes = []
    for _run, pod, _start in weekly_pods_on(day):
        codes.append(pod.format_code)
    practice = practice_on(day)
    if practice is not None and practice.format_code not in codes:
        codes.append(practice.format_code)
    return codes


def weekly_practice_at(set_code: str | None, event_time: datetime) -> PracticeDay | None:
    if not set_code:
        return None
    format_code = resolve_format_code(set_code)
    for run, pod, start in weekly_pods_on(event_time.astimezone(SCHEDULE_TZ).date()):
        if start == event_time and pod.format_code == format_code:
            return PracticeDay(run, format_code)
    return None


def practice_run_for_thread(thread_id: int, day: date) -> PracticeRun | None:
    for run in PRACTICE_RUNS:
        if run.thread_id == thread_id and day <= run.last_day:
            return run
    return None


def practice_run_offered(set_code: str | None, event_time: datetime) -> PracticeRun | None:
    """The run a player can make a pod for by hand, at any hour while it lasts and only on its own formats"""
    format_code = resolve_format_code(set_code)
    for run in PRACTICE_RUNS:
        if run.covers(event_time.astimezone(SCHEDULE_TZ).date()) and format_code in run.formats:
            return run
    return None


def practice_for_pod(set_code: str | None, event_time: datetime) -> PracticeDay | None:
    weekly = weekly_practice_at(set_code, event_time)
    if weekly is not None:
        return weekly
    practice = practice_on(event_time.astimezone(SCHEDULE_TZ).date())
    if practice is None or owning_slot_key(event_time) is None:
        return None
    if not set_code or resolve_format_code(set_code) != practice.format_code:
        return None
    return practice


def practice_for_event(name: str, set_code: str | None, event_time: datetime) -> PracticeDay | None:
    """The practice a created pod runs, which only a pod named for it does: its overflow tables are normal pods"""
    if not set_code:
        return None
    run = practice_run_offered(set_code, event_time)
    if run is None or run.label not in name:
        return None
    return PracticeDay(run, resolve_format_code(set_code))


def qualified_ids_for_event(name: str, set_code: str | None, event_time: datetime) -> frozenset[str]:
    """Signups holding the practice role, who take a practice pod's table ahead of everyone else"""
    practice = practice_for_event(name, set_code, event_time)
    if practice is None:
        return frozenset()
    return role_holder_ids(practice.run.role_name)


def practice_role_name(set_code: str | None, event_time: datetime) -> str | None:
    practice = practice_for_pod(set_code, event_time)
    return practice.run.role_name if practice else None
