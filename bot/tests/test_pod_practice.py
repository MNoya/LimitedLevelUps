from datetime import date, datetime

import pytest

from bot.services.pod_practice import practice_for_pod, practice_on
from bot.services.pod_schedule import SCHEDULE_TZ


@pytest.mark.parametrize("day, expected", [
    (date(2026, 12, 7), None),
    (date(2026, 12, 8), "TRK"),
    (date(2026, 12, 9), None),
    (date(2026, 12, 10), "FRA"),
    (date(2026, 12, 12), "TRK"),
    (date(2027, 1, 15), "FRA"),
    (date(2027, 1, 16), None),
])
def test_alc_practice_runs_every_other_day_alternating_trk_and_fra(day, expected):
    practice = practice_on(day)

    code = practice.format_code if practice else None

    assert code == expected


@pytest.mark.parametrize("set_code, hour, is_practice", [
    ("TRK", 14, True),
    ("TRK", 21, True),
    ("DSK", 14, False),
    ("TRK", 18, False),
])
def test_only_a_slot_time_pod_on_the_practice_format_is_practice(set_code, hour, is_practice):
    event_time = datetime(2026, 12, 8, hour, 0, tzinfo=SCHEDULE_TZ)

    practice = practice_for_pod(set_code, event_time)

    assert (practice is not None) is is_practice
