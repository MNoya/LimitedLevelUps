"""The pod format calendar grid, rendered to PNG for the `/pod-schedule` embed.

Each cell lists the formats the schedule planned for that day, named by code, in two rows at most. A community
flashback pick shows blue, the fixed sets grey, and a past day dims to what was scheduled then rather than the
off-grid pods players ran. Two days break the pattern and each gets a filled date band: the day a new set
arrives, and the Set Championship. A one-off event in `CALENDAR_EVENTS` fills its band mythic orange, and a
practice day or a weekly practice pod names its format in green.

Discord fits an embed image inside 400x300, so the layout is sized in logical pixels well under that and
drawn at `SCALE`: a narrower logical grid is shown larger, which is the only lever the image has over how
big its labels land on screen. `_cell_width` holds the grid inside that box's ratio, since an image scaled
down by its height renders short of the full width and narrows the whole embed with it.

`ACCENT` is the embed's green saturated up: the flagged band is a small patch of colour on a grey grid, and
the embed's own green washes out at that size.

Type matches the site — Bebas Neue for dates and format codes, tracked Space Grotesk for the weekday row.
Set symbols are the white-on-transparent PNGs `bot/scripts/generate_set_symbols.py` writes for the site;
a code with no file renders as its label alone. Pillow-only, deterministic, no network and no DB.
"""
from __future__ import annotations

import io
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from math import ceil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from bot.services.championship_dates import championship_on
from bot.services.pod_format import PEASANT_CODE, BALLOT_EXTRA_CODES, is_custom
from bot.services.pod_format_schedule import (
    CALENDAR_EVENTS,
    FLASHBACK,
    calendar_days,
    extras_on,
    is_rotation_day,
    latest_on,
    scheduled_formats,
)
from bot.services.pod_practice import PracticeRun, practice_formats_on

SYMBOLS_DIR = Path(__file__).resolve().parents[2] / "frontend" / "public" / "set-symbols"
CUBE_SYMBOL = "cube"
FONTS_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"
FONT_DISPLAY = FONTS_DIR / "BebasNeue-Regular.ttf"
FONT_LABEL = FONTS_DIR / "SpaceGrotesk-Variable.ttf"
LABEL_WEIGHT = "Medium"

SCALE = 3
COLS = 7
CELL_W = 42
CELL_H = 34
PAD = 5
WEEKDAY_H = 12
BAND_H = 12
ROW_H = 11
SYMBOL_PX = 9
SYMBOL_GAP = 1.5
NUM_SIZE = 9
CODE_SIZE = 9
WEEKDAY_SIZE = 6
WEEKDAY_TRACKING = 1
GRID_W = 1
MIN_ASPECT = 4 / 3
WEEKDAY_NAMES = ("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")
CHAMPIONSHIP_LABEL = "CHAMPS"
PLACEHOLDER_LABEL = "TBD"
TOURNAMENT_LABEL = "ALC"
TOURNAMENT_SYMBOL = "alc-practice"
MAX_CELL_FORMATS = 2

RGB = tuple[int, int, int]
CellEntry = tuple[str, RGB, str]

ACCENT = (25, 225, 108)

BACKGROUND = (43, 45, 49)
CELL = (49, 51, 56)
CELL_PAST = (45, 47, 51)
CELL_TOURNAMENT = (74, 65, 50)
BAND = (58, 61, 67)
BAND_PAST = (51, 53, 58)
GRID = (78, 82, 90)
TEXT = (219, 222, 225)
MUTED = (160, 167, 176)
DIM = (138, 144, 153)
ARRIVAL = ACCENT
CHAMPIONSHIP = (201, 156, 84)
MYTHIC = (243, 131, 0)
PLACEHOLDER = (153, 170, 255)
PRACTICE = ACCENT
ON_FLAG = (30, 32, 35)
TODAY = ACCENT


@dataclass(frozen=True)
class DayCell:
    rows: list[list[CellEntry]]
    flag: RGB | None = None
    fill: RGB | None = None


def render_calendar_png(today: date, weeks: int) -> bytes:
    """`weeks` Monday-start weeks from the week holding `today`, each cell carrying what its day adds on top
    of the daily set. Today is outlined; the arrival of a new set and the championship each fill their own
    date band, so a reader finds the two days that matter without reading every cell.

    Both flags are derived per day, so a span long enough to hold two rotations bands them both, and it marks
    the incoming set's championship as readily as the one the set live today holds."""
    cells = {}
    for day in calendar_days(today, weeks):
        cells[day] = DayCell(_rows_for(day, past=day < today), _flag_fill(day))
    return _render_grid(today, cells)


def render_practice_png(run: PracticeRun, today: date) -> bytes:
    """The weeks left of a practice run and the gold days of its tournament, naming only the run's own formats"""
    first_day = max(today, run.first_day)
    first_monday = calendar_days(first_day, 1)[0]
    tournament_days = {event_day.day: event_day.subject for event_day in run.tournament.days} if run.tournament else {}
    last_day = max(run.last_day, *tournament_days) if tournament_days else run.last_day
    weeks = (last_day - first_monday).days // COLS + 1
    cells = {}
    for day in calendar_days(first_day, weeks):
        if day in tournament_days:
            rows = [
                [(TOURNAMENT_LABEL, CHAMPIONSHIP, TOURNAMENT_SYMBOL)],
                [(tournament_days[day].upper(), CHAMPIONSHIP, "")],
            ]
            cells[day] = DayCell(rows, flag=CHAMPIONSHIP, fill=CELL_TOURNAMENT)
            continue
        color = DIM if day < today else PRACTICE
        cells[day] = DayCell([[(code, color, code)] for code in practice_formats_on(day)])
    return _render_grid(today, cells)


def _render_grid(today: date, cells: dict[date, DayCell]) -> bytes:
    weeks = len(cells) // COLS
    cell_w = _cell_width(weeks)
    width = _px(PAD * 2 + COLS * cell_w)
    height = _px(PAD * 2 + WEEKDAY_H + weeks * CELL_H)

    image = Image.new("RGB", (width, height), BACKGROUND)
    draw = ImageDraw.Draw(image)
    _draw_weekday_header(draw, today, cell_w)
    for index, (day, cell) in enumerate(cells.items()):
        _draw_day(draw, day, cell, index, today=today, cell_w=cell_w)
    _draw_grid(draw, weeks, cell_w)
    for index, day in enumerate(cells):
        if day == today:
            x, y = _cell_origin(index, cell_w)
            draw.rectangle([x, y, x + _px(cell_w), y + _px(CELL_H)], outline=TODAY, width=_px(GRID_W))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def _cell_width(weeks: int) -> int:
    """How wide a cell is drawn for a span of `weeks`. Discord fits an embed image inside 400x300 keeping its
    ratio, so a grid taller than 4:3 is scaled down by its height, renders short of the full width, and drags
    the whole embed narrow enough to wrap the message lines above it. Past six weeks the cells widen to hold
    that ratio, which also shows them larger rather than smaller."""
    height = PAD * 2 + WEEKDAY_H + weeks * CELL_H
    return max(CELL_W, ceil((MIN_ASPECT * height - PAD * 2) / COLS))


def _draw_weekday_header(draw: ImageDraw.ImageDraw, today: date, cell_w: int) -> None:
    """Today's own column header wears the accent, so the eye runs from the weekday down to the outlined
    cell instead of hunting for it."""
    for column, name in enumerate(WEEKDAY_NAMES):
        center = _px(PAD + column * cell_w + cell_w // 2)
        color = TODAY if column == today.weekday() else MUTED
        _draw_tracked(draw, name, center, _px(PAD), color)


def _draw_day(draw: ImageDraw.ImageDraw, day: date, cell: DayCell, index: int, *, today: date,
              cell_w: int) -> None:
    x, y = _cell_origin(index, cell_w)
    past = day < today
    flag = cell.flag

    draw.rectangle([x, y, x + _px(cell_w), y + _px(CELL_H)], fill=cell.fill or (CELL_PAST if past else CELL))
    draw.rectangle([x, y, x + _px(cell_w), y + _px(BAND_H)], fill=flag or (BAND_PAST if past else BAND))

    number = f"{day:%b %-d}".upper() if day.day == 1 else f"{day:%-d}"
    number_color = ON_FLAG if flag else (DIM if past else TEXT)
    draw.text((x + _px(cell_w // 2), y + _px(BAND_H // 2)), number, font=_font(FONT_DISPLAY, NUM_SIZE),
              fill=number_color, anchor="mm")

    rows = cell.rows
    for offset, row in enumerate(rows):
        top = _row_top(y, len(rows)) + _px(offset * ROW_H)
        if len(row) == 1:
            label, color, symbol = row[0]
            _draw_row(draw, x, top, label, color, symbol, cell_w)
        else:
            _draw_shared_row(draw, x, top, row, cell_w)


def _flag_fill(day: date) -> RGB | None:
    if is_rotation_day(day):
        return ARRIVAL
    if championship_on(day) is not None:
        return CHAMPIONSHIP
    if day in CALENDAR_EVENTS:
        return MYTHIC
    return None


def _rows_for(day: date, *, past: bool) -> list[list[CellEntry]]:
    """One row per format, practice first; past the row cap the leading formats share one row"""
    if championship_on(day) is not None:
        return [[(CHAMPIONSHIP_LABEL, CHAMPIONSHIP, latest_on(day))]]
    event = CALENDAR_EVENTS.get(day)
    if event is not None:
        return [[(event.label, MYTHIC, event.set_code)]]
    latest = latest_on(day)
    if is_rotation_day(day):
        entries = [(latest, ARRIVAL, latest)]
        entries.extend((_cell_label(code), _format_color(code, latest, past), code) for code in extras_on(day))
        return [[entry] for entry in entries[:MAX_CELL_FORMATS]]
    practice_codes = practice_formats_on(day)
    codes = practice_codes + [code for code in scheduled_formats(day) if code not in practice_codes]
    entries = []
    for code in codes:
        color = PRACTICE if code in practice_codes and not past else _format_color(code, latest, past)
        entries.append((_cell_label(code), color, code))
    labelled_count = MAX_CELL_FORMATS - 1
    if len(entries) <= MAX_CELL_FORMATS:
        return [[entry] for entry in entries]
    symbol_only = entries[:-labelled_count]
    return [symbol_only, *([entry] for entry in entries[-labelled_count:])]


def _format_color(code: str, latest: str, past: bool) -> RGB:
    """A scheduled community flashback pick, the voted set or the TBD placeholder, shows blue to stand out from
    the latest set and the staple cube. A past day is history, not a vote, so it dims."""
    if past:
        return DIM
    if code != latest and (not is_custom(code) or code in BALLOT_EXTRA_CODES):
        return PLACEHOLDER
    return TEXT


def _cell_label(code: str) -> str:
    """A flashback day with no set chosen has no code to show, so its cell names what is still missing."""
    return PLACEHOLDER_LABEL if code == FLASHBACK else code


def _draw_row(draw: ImageDraw.ImageDraw, cell_x: int, top: int, label: str, color: RGB, symbol: str,
              cell_w: int) -> None:
    """One centred symbol-and-code row. Centring the pair rather than left-aligning it keeps a one-row cell
    reading as a calendar entry instead of a list of one."""
    long_label = len(label) >= len(PEASANT_CODE)
    font = _font(FONT_DISPLAY, CODE_SIZE - 1 if long_label else CODE_SIZE)
    mark = _symbol(symbol)
    mark_w = _px(SYMBOL_PX) + (_px(SYMBOL_GAP) if label else 0) if mark is not None else 0
    x = cell_x + (_px(cell_w) - mark_w - font.getlength(label)) / 2
    if mark is not None:
        draw.bitmap((round(x), top), mark, fill=color)
        x += mark_w
    draw.text((round(x), top), label, font=font, fill=color)


def _draw_shared_row(draw: ImageDraw.ImageDraw, cell_x: int, top: int, entries: list[CellEntry],
                     cell_w: int) -> None:
    """Several formats on one row, named left to right while they fit; the rightmost names are kept first"""
    font = _font(FONT_DISPLAY, CODE_SIZE)
    entry_gap = _px(SYMBOL_GAP * 2)
    room = _px(cell_w - SYMBOL_GAP * 2)
    named = [True] * len(entries)
    for index in range(len(entries) + 1):
        widths = [_entry_width(entry, font, show) for entry, show in zip(entries, named)]
        total = sum(widths) + entry_gap * (len(entries) - 1)
        if total <= room or index == len(entries):
            break
        named[index] = False
    x = cell_x + (_px(cell_w) - total) / 2
    for (label, color, symbol), show, width in zip(entries, named, widths):
        mark = _symbol(symbol)
        label_x = x
        if mark is not None:
            draw.bitmap((round(x), top), mark, fill=color)
            label_x += _px(SYMBOL_PX) + _px(SYMBOL_GAP)
        if show or mark is None:
            draw.text((round(label_x), top), label, font=font, fill=color)
        x += width + entry_gap


def _entry_width(entry: CellEntry, font: ImageFont.FreeTypeFont, named: bool) -> float:
    label, _color, symbol = entry
    if _symbol(symbol) is None:
        return font.getlength(label)
    if not named:
        return _px(SYMBOL_PX)
    return _px(SYMBOL_PX) + _px(SYMBOL_GAP) + font.getlength(label)


def _row_top(cell_y: int, rows: int) -> int:
    """Top of the first content row, so one row sits centred in the space under the band and two stack."""
    free = _px(CELL_H - BAND_H)
    return cell_y + _px(BAND_H) + (free - rows * _px(ROW_H)) // 2


def _draw_grid(draw: ImageDraw.ImageDraw, weeks: int, cell_w: int) -> None:
    """One pass of full-length rules over the filled cells, so every line has the same weight. Per-cell
    outlines would double up wherever two cells meet and leave the outer frame half as heavy."""
    left, top = _px(PAD), _px(PAD + WEEKDAY_H)
    right, bottom = left + _px(COLS * cell_w), top + _px(weeks * CELL_H)
    for column in range(COLS + 1):
        x = left + _px(column * cell_w)
        draw.line([x, top, x, bottom], fill=GRID, width=_px(GRID_W))
    for row in range(weeks + 1):
        y = top + _px(row * CELL_H)
        draw.line([left, y, right, y], fill=GRID, width=_px(GRID_W))


def _cell_origin(index: int, cell_w: int) -> tuple[int, int]:
    row, column = divmod(index, COLS)
    return _px(PAD + column * cell_w), _px(PAD + WEEKDAY_H + row * CELL_H)


def _draw_tracked(draw: ImageDraw.ImageDraw, text: str, center_x: int, y: int, color: RGB) -> None:
    """Letter-spaced small caps, drawn glyph by glyph because Pillow has no tracking. Mirrors the site's
    `tracking-[0.2em]` header treatment, which is most of why those labels read as headers at all."""
    font = _label_font(WEEKDAY_SIZE)
    tracking = _px(WEEKDAY_TRACKING)
    widths = [font.getlength(character) for character in text]
    x = center_x - (sum(widths) + tracking * (len(text) - 1)) / 2
    for character, width in zip(text, widths):
        draw.text((x, y), character, font=font, fill=color)
        x += width + tracking


def _px(logical: float) -> int:
    return round(logical * SCALE)


@lru_cache(maxsize=8)
def _font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), _px(size))


@lru_cache(maxsize=4)
def _label_font(size: int) -> ImageFont.FreeTypeFont:
    font = ImageFont.truetype(str(FONT_LABEL), _px(size))
    font.set_variation_by_name(LABEL_WEIGHT)
    return font


@lru_cache(maxsize=64)
def _symbol(code: str) -> Image.Image | None:
    """The format's symbol as an alpha mask, so `bitmap` can paint it in whatever ink the cell uses."""
    path = _symbol_path(code)
    if path is None:
        return None
    side = _px(SYMBOL_PX)
    return Image.open(path).convert("RGBA").resize((side, side), Image.LANCZOS).getchannel("A")


def _symbol_path(code: str) -> Path | None:
    """The format's own set-symbol PNG first, so a cube with an uploaded symbol like MEMA uses it, then the
    generic cube symbol for a custom format that has none."""
    own = SYMBOLS_DIR / f"{code.lower()}.png"
    if own.exists():
        return own
    if is_custom(code):
        cube = SYMBOLS_DIR / f"{CUBE_SYMBOL}.png"
        if cube.exists():
            return cube
    return None
