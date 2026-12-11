from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from bot.services.pod_format import resolve_format_code
from bot.services.pod_schedule import ALC_PRACTICE_ROLE_NAME, SCHEDULE_TZ
from bot.services.pod_signals import owning_slot_key


@dataclass(frozen=True)
class PracticeRun:
    label: str
    role_name: str
    first_day: date
    last_day: date
    formats: tuple[str, ...]
    every_days: int = 2
    thread_id: int | None = None

    def format_on(self, day: date) -> str | None:
        if day < self.first_day or day > self.last_day:
            return None
        offset = (day - self.first_day).days
        if offset % self.every_days:
            return None
        return self.formats[offset // self.every_days % len(self.formats)]


@dataclass(frozen=True)
class PracticeDay:
    run: PracticeRun
    format_code: str


PRACTICE_RUNS: tuple[PracticeRun, ...] = (
    PracticeRun("ALC Practice", ALC_PRACTICE_ROLE_NAME, date(2026, 12, 8), date(2027, 1, 15), ("TRK", "FRA"),
                thread_id=1576715166668562562),
)


def practice_on(day: date) -> PracticeDay | None:
    for run in PRACTICE_RUNS:
        code = run.format_on(day)
        if code is not None:
            return PracticeDay(run, code)
    return None


def practice_run_for_thread(thread_id: int, day: date) -> PracticeRun | None:
    for run in PRACTICE_RUNS:
        if run.thread_id == thread_id and day <= run.last_day:
            return run
    return None


def practice_for_pod(set_code: str | None, event_time: datetime) -> PracticeDay | None:
    practice = practice_on(event_time.astimezone(SCHEDULE_TZ).date())
    if practice is None or owning_slot_key(event_time) is None:
        return None
    if not set_code or resolve_format_code(set_code) != practice.format_code:
        return None
    return practice


def practice_role_name(set_code: str | None, event_time: datetime) -> str | None:
    practice = practice_for_pod(set_code, event_time)
    return practice.run.role_name if practice else None
