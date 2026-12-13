"""Pod-draft slot table, role names, and the underfill-nudge copy.

Pure date/selection logic — no Discord, no DB. The APScheduler wiring lives in bot/tasks/pod_underfill.py.
"""
from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from bot import emojis
from bot.discord_helpers import plural
from bot.services import pod_format, pod_format_interest
from bot.services.pod_reminder_copy import (
    DRAFT_STARTED,
    FULL_POD_ASK,
    RECRUITING_MAYBE,
    RECRUITING_READY,
    RECRUITING_SECOND_TABLE,
    RECRUITING_SHORT,
    SLOT_SHORT_CLOSED,
    SLOT_SHORT_LEAD,
    SLOT_SHORT_OFF_DM_PAIR,
    SLOT_SHORT_OFF_DM_SOLO,
    STAGED_TABLE_SHORT,
    TEAM_DRAFT_ASK,
)


NUM_RE = re.compile(r"#(\d+)")

SCHEDULE_TZ = ZoneInfo("America/New_York")
PACIFIC = ZoneInfo("America/Los_Angeles")

WEDNESDAY = 2
THURSDAY = 3
SATURDAY = 5

SLOT_EMOJI_AMERICAS = "🌎"
SLOT_EMOJI_EU = "🇪🇺"
SLOT_EMOJI_SATURDAY = "🪐"

CHAT_ANNOUNCE_MARKER = "used `/draft`"

TEAM_DRAFT_PLAYERS = 6

POD_DRAFTERS_ROLE_NAME = "Pod Drafters"
ORGANIZER_ROLE_NAME = "Organizer"
EARLY_POD_ROLE_NAME = "Early Pod"
LATE_POD_ROLE_NAME = "Late Pod"
POD_QUEUE_ROLE_NAME = "Pod Draft Queue"
MOCK_DRAFT_ROLE_NAME = "Mock Draft"
ALC_PRACTICE_ROLE_NAME = "ALC Practice"
ALC_WEEKEND_POD_START = time(8, 0)

CREATE_MENTIONS_EARLY = f"@{EARLY_POD_ROLE_NAME}"
CREATE_MENTIONS_LATE = f"@{LATE_POD_ROLE_NAME}"
CREATE_DESCRIPTION = f"{SLOT_EMOJI_AMERICAS} Please RSVP"
CREATE_DESCRIPTION_EARLY = f"{SLOT_EMOJI_EU} Early Draft! Please RSVP"
CREATE_DESCRIPTION_SAT = f"{SLOT_EMOJI_SATURDAY} Weekend Draft! Please RSVP"


@dataclass(frozen=True)
class WeeklySlot:
    weekday: int
    start: time
    description: str
    emoji: str
    mentions: str
    send_monday_noon: bool = False


WEEKLY_SLOTS: tuple[WeeklySlot, ...] = (
    WeeklySlot(
        WEDNESDAY, time(21, 0), CREATE_DESCRIPTION, SLOT_EMOJI_AMERICAS, CREATE_MENTIONS_LATE, send_monday_noon=True
    ),
    WeeklySlot(THURSDAY, time(14, 0), CREATE_DESCRIPTION_EARLY, SLOT_EMOJI_EU, CREATE_MENTIONS_EARLY),
    WeeklySlot(SATURDAY, time(15, 0), CREATE_DESCRIPTION_SAT, SLOT_EMOJI_SATURDAY, CREATE_MENTIONS_EARLY),
)


def slots_for_week(monday: date) -> list[datetime]:
    return [
        datetime.combine(monday + timedelta(days=slot.weekday), slot.start, tzinfo=SCHEDULE_TZ)
        for slot in WEEKLY_SLOTS
    ]


def slot_by_weekday(weekday: int) -> WeeklySlot | None:
    for slot in WEEKLY_SLOTS:
        if slot.weekday == weekday:
            return slot
    return None


def next_slot_datetime(slot: WeeklySlot, *, now: datetime | None = None) -> datetime:
    """The next future occurrence of a slot in ET, for rendering a localized Discord timestamp."""
    now = now or datetime.now(SCHEDULE_TZ)
    candidate = datetime.combine(
        now.date() + timedelta(days=(slot.weekday - now.weekday()) % 7), slot.start, tzinfo=SCHEDULE_TZ
    )
    if candidate <= now:
        candidate += timedelta(days=7)
    return candidate


def highest_event_number(event_names: Iterable[str]) -> int:
    """Largest '#N' across recorded pod names, so a new pod's number continues upward."""
    highest = 0
    for name in event_names:
        match = NUM_RE.search(name or "")
        if match is not None:
            highest = max(highest, int(match.group(1)))
    return highest


_DATE_SUFFIX_RE = re.compile(r"\s+-\s+[A-Z][a-z]+\s+\d{1,2}$")


def short_event_name(name: str) -> str:
    """Pod name without the trailing ' - Month Day' suffix the scheduler appends, for tight inline copy."""
    return _DATE_SUFFIX_RE.sub("", name)


def render_pod_name(name: str) -> str:
    """The pod's bold name with its format symbol closing it, so a reader spots the format from the glyph
    before reading the code. A cube, and a set with no uploaded symbol, wears its interest glyph instead; a
    name whose format cannot be read back stays plain. The symbol closes the name with no space before it,
    and every line using this puts a space after it so the glyph does not touch the next word."""
    code, _rest = pod_format.split_format_prefix(name)
    if code is None:
        return f"**{name}**"
    return f"**{name}**{pod_format_interest.format_emoji(code)}"


def build_recruiting_message(
    thread_name: str,
    count: int,
    aim: int,
    event_time: datetime,
    jump_url: str,
    maybe_count: int = 0,
) -> str:
    """The pod's public status in one message: how many are in, what the next number gets them, and where
    to sign up. One shape carries a pod from its first signup to its lobby, so the surface a player learns
    to read never disappears and never reads as closed.

    One number is asked for at a time. Under the floor the only thing a reader decides is whether to make
    the draft happen, so the aim would compete with the ask; past the floor the aim is the ask. A full pod
    has nothing left to ask for and switches to its Yes and Maybe counts, keeping the link, because a player
    who drops at game time is the common way an eight-player pod plays with seven. Once Yes and Maybe
    together reach two tables, the same line says so.

    Never adds a role mention — pinging is the caller's call; edits keep a mention already in the message so
    a pinged player still sees why."""
    name = render_pod_name(short_event_name(thread_name))
    unix = int(event_time.timestamp())
    shared = {
        "hello": emojis.prefix("chordoHello"), "name": name, "count": count, "unix": unix,
        "jump_url": jump_url, "manat": emojis.get("manat"),
    }
    if count < aim:
        needed, ask = players_to_next_table(count, aim)
        return RECRUITING_SHORT.format(needed=needed, plural=plural(needed), ask=ask, **shared).rstrip()
    maybe = RECRUITING_MAYBE.format(maybe=maybe_count) if maybe_count else ""
    tail = RECRUITING_SECOND_TABLE if count + maybe_count >= 2 * aim else ""
    return RECRUITING_READY.format(yes=count, maybe=maybe, tail=tail, **shared).rstrip()


def build_slot_short_rally(
    slot_name: str, count: int, mentions: list[str], slot_time: datetime, jump_url: str,
) -> str:
    """The recruiting reminder's own line with the hourglass in place of the greeting and the signups named"""
    needed, ask = players_to_next_table(count, TEAM_DRAFT_PLAYERS)
    return RECRUITING_SHORT.format(
        hello=SLOT_SHORT_LEAD, name=render_pod_name(short_event_name(slot_name)), unix=int(slot_time.timestamp()),
        needed=needed, plural=plural(needed), ask=f"{ask} with {' '.join(mentions)}", manat=emojis.get("manat"),
        jump_url=jump_url,
    ).rstrip()


def build_slot_short_closed(slot_name: str, mentions: list[str]) -> str:
    return SLOT_SHORT_CLOSED.format(name=render_pod_name(short_event_name(slot_name)), mentions=" ".join(mentions))


def build_slot_short_off_dm(slot_name: str, other_signup: str | None) -> str:
    name = render_pod_name(short_event_name(slot_name))
    if other_signup is None:
        return SLOT_SHORT_OFF_DM_SOLO.format(name=name)
    return SLOT_SHORT_OFF_DM_PAIR.format(name=name, other=other_signup)


def players_to_next_table(count: int, aim: int) -> tuple[int, str]:
    """Seats short of a Team Draft while under the floor, of a full pod past it, with the ask that names it"""
    if count < TEAM_DRAFT_PLAYERS:
        return TEAM_DRAFT_PLAYERS - count, TEAM_DRAFT_ASK
    return max(1, aim - count), FULL_POD_ASK


def build_staged_table_message(
    name: str, needed: int, event_time: datetime, thread_url: str,
) -> str:
    """The ask a table opens with when the split left it short of a pod.

    A table born ten minutes before the draft has no recruiting beats left to run: they are armed hours
    out and a pod created after them skips every one. So it asks once, here, and points at its own thread
    rather than a signup card, because the players it needs join by walking in."""
    return STAGED_TABLE_SHORT.format(
        hello=emojis.prefix("chordoHello"),
        name=render_pod_name(short_event_name(name)),
        unix=int(event_time.timestamp()),
        needed=needed,
        plural=plural(needed),
        manat=emojis.get("manat"),
        thread_url=thread_url,
    )


def build_underfill_fired_message(name: str, player_count: int, thread_url: str) -> str:
    """The terminal form of the recruiting nudge once the draft starts: a fired record linking the pod
    thread. Carries no signup link, so `clear_underfill_nudge` cannot match it and a later cancel leaves
    the record standing. One line for every pod, pairings included: the thread it links carries those in
    its registration embed."""
    players = "players" if player_count != 1 else "player"
    return DRAFT_STARTED.format(
        hello=emojis.prefix("chordoHello"), name=render_pod_name(short_event_name(name)), count=player_count,
        players=players, thread_url=thread_url, manat=emojis.get("manat"),
    )


def pacific_to_schedule_time(wall: time) -> time:
    return datetime.combine(date.today(), wall, tzinfo=PACIFIC).astimezone(SCHEDULE_TZ).time()
