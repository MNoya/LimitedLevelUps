from __future__ import annotations

import io
import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path

import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from bot.config import settings
from bot.services.daily_sealed_post import vote_share

log = logging.getLogger(__name__)

FONTS_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"
FONT_DISPLAY = FONTS_DIR / "BebasNeue-Regular.ttf"
FONT_BODY = FONTS_DIR / "SpaceGrotesk-Variable.ttf"
FONT_NUM = FONTS_DIR / "HankenGrotesk-Variable.ttf"
FONT_MANA = FONTS_DIR / "mana.ttf"
SYMBOLS_DIR = Path(__file__).resolve().parents[2] / "frontend" / "public" / "set-symbols"

SCALE = 2
CARD_W = 140
CARD_H = round(CARD_W * 680 / 488)
STACK_REVEAL = round(CARD_W * 0.155)
MIN_WIDTH = 640
FETCH_WORKERS = 8
FETCH_TIMEOUT_SECONDS = 15
FETCH_HEADERS = {"user-agent": "LimitedLevelUps/1.0", "accept": "image/*"}

BACKGROUND = (10, 12, 16)
TILE = (29, 35, 48)
TEXT = (230, 236, 245)
SUBTLE = (184, 192, 208)
GREEN = (46, 232, 92)
BADGE = (230, 230, 230)
PIP_INK = (17, 17, 17)
PIP_FILLS = {
    "W": (240, 242, 192),
    "U": (181, 205, 227),
    "B": (172, 162, 154),
    "R": (219, 134, 100),
    "G": (147, 180, 131),
    "C": (190, 185, 178),
}
MANA_GLYPHS = {"W": "\ue600", "U": "\ue601", "B": "\ue602", "R": "\ue603", "G": "\ue604", "C": "\ue904"}
LAND_GLYPH = "\ue622"

LAND_PILE = "land"
MANA_VALUE_SLOTS = (0, 1, 2, 3, 4, 5, 6)
BASIC_NAMES = {"W": "Plains", "U": "Island", "B": "Swamp", "R": "Mountain", "G": "Forest"}
SITE_LABEL = "limitedlevelups.com/daily-sealed"


@dataclass(frozen=True)
class DeckImageTitle:
    day: date
    set_code: str
    set_name: str
    number: int
    colors: str
    votes: int
    total_votes: int
    name: str | None
    avatar: bytes | None = None
    label: str = "BEST BUILD"


@dataclass(frozen=True)
class DeckEntry:
    name: str
    image: str
    copies: int = 1


@dataclass(frozen=True)
class Pile:
    key: str
    entries: list[DeckEntry]


def best_build_png(title: DeckImageTitle, cards: list[dict], basics: dict[str, int]) -> bytes:
    piles = mana_value_piles(cards, basic_entries(basics, title.set_code))
    images = fetch_card_images([entry.image for pile in piles for entry in pile.entries])
    return DeckImage(title, piles, images).png()


def mana_value_piles(cards: list[dict], basics: list[DeckEntry]) -> list[Pile]:
    by_slot: dict[str, list[DeckEntry]] = {}
    for card in sorted(cards, key=lambda card: (card["cmc"], card["name"])):
        entry = DeckEntry(name=card["name"], image=card.get("image") or "")
        by_slot.setdefault(pile_key(card), []).append(entry)
    if basics:
        by_slot.setdefault(LAND_PILE, []).extend(basics)
    order = [LAND_PILE, *(f"mv{value}" for value in MANA_VALUE_SLOTS)]
    return [Pile(key=key, entries=by_slot[key]) for key in order if key in by_slot]


def pile_key(card: dict) -> str:
    if is_land(card):
        return LAND_PILE
    return f"mv{min(int(card['cmc']), MANA_VALUE_SLOTS[-1])}"


def is_land(card: dict) -> bool:
    return any("Land" in part for part in card.get("types", []))


def basic_entries(basics: dict[str, int], set_code: str) -> list[DeckEntry]:
    counted = [(color, basics.get(color, 0)) for color in BASIC_NAMES if basics.get(color, 0) > 0]
    if not counted:
        return []
    art = basic_land_art(set_code, [BASIC_NAMES[color] for color, _ in counted])
    entries = []
    for color, copies in counted:
        name = BASIC_NAMES[color]
        entries.append(DeckEntry(name=name, image=art.get(f"{set_code.lower()}|{name.lower()}", ""), copies=copies))
    return entries


def basic_land_art(set_code: str, names: list[str]) -> dict[str, str]:
    identifiers = [{"name": name, "set": set_code.lower()} for name in names]
    url = f"{settings.public_site_url.rstrip('/')}/api/card-images"
    try:
        response = requests.post(url, json={"identifiers": identifiers}, timeout=FETCH_TIMEOUT_SECONDS)
        response.raise_for_status()
        return response.json().get("images", {})
    except (requests.RequestException, ValueError):
        log.warning(f"daily-sealed: basic land art for {set_code} failed to load", exc_info=True)
        return {}


def fetch_card_images(urls: list[str]) -> dict[str, Image.Image]:
    unique = sorted({url for url in urls if url})
    with ThreadPoolExecutor(max_workers=FETCH_WORKERS) as pool:
        fetched = pool.map(fetch_card_image, unique)
    return {url: image for url, image in zip(unique, fetched) if image is not None}


def fetch_card_image(url: str) -> Image.Image | None:
    try:
        response = requests.get(url, headers=FETCH_HEADERS, timeout=FETCH_TIMEOUT_SECONDS)
        response.raise_for_status()
        image = Image.open(io.BytesIO(response.content)).convert("RGBA")
    except (requests.RequestException, OSError):
        log.warning(f"daily-sealed: card image {url} failed to load", exc_info=True)
        return None
    return framed_card(image.resize((px(CARD_W), px(CARD_H)), Image.LANCZOS))


class DeckImage:
    PAD_X = 24
    PAD_TOP = 24
    PAD_BOTTOM = 12
    SECTION_GAP = 16
    HEADER_H = 24
    GLYPH_SIZE = 22
    HEADER_GAP = 16
    TITLE_SIZE = 18
    TRACKING = 0.12
    PIP_SIZE = 15
    PIP_GAP = 1
    DATE_GAP = 12
    AVATAR_SIZE = 24
    BUILDER_GAP = 10
    VOTES_SIZE = 14
    COLUMN_GAP = 10
    COLUMN_HEADER_H = 24
    COLUMN_HEADER_GAP = 6
    COUNT_SIZE = 14
    LAND_GLYPH_SIZE = 14
    FOOTER_SIZE = 15
    FOOTER_OVERHANG = 12

    def __init__(self, title: DeckImageTitle, piles: list[Pile], images: dict[str, Image.Image]) -> None:
        self.title = title
        self.piles = piles
        self.images = images
        tallest = max(stack_height(len(pile.entries)) for pile in piles)
        piles_width = len(piles) * CARD_W + (len(piles) - 1) * self.COLUMN_GAP
        self.width = max(MIN_WIDTH, self.PAD_X * 2 + piles_width)
        self.piles_top = self.PAD_TOP + self.HEADER_H + self.SECTION_GAP
        self.footer_top = self.piles_top + self.COLUMN_HEADER_H + self.COLUMN_HEADER_GAP + tallest + self.SECTION_GAP
        self.height = self.footer_top + self.FOOTER_SIZE + self.PAD_BOTTOM
        self.canvas = Image.new("RGBA", (px(self.width), px(self.height)), BACKGROUND)
        self.draw = ImageDraw.Draw(self.canvas)

    def png(self) -> bytes:
        self.draw_header()
        for index, pile in enumerate(self.piles):
            self.draw_pile(pile, self.PAD_X + index * (CARD_W + self.COLUMN_GAP))
        self.draw_footer()
        buffer = io.BytesIO()
        self.canvas.convert("RGB").save(buffer, format="PNG")
        return buffer.getvalue()

    def draw_header(self) -> None:
        middle = self.PAD_TOP + self.HEADER_H / 2
        left = self.PAD_X
        glyph = set_glyph(self.title.set_code, self.GLYPH_SIZE)
        if glyph is not None:
            self.canvas.alpha_composite(glyph, (px(left), px(middle - self.GLYPH_SIZE / 2)))
            left += self.GLYPH_SIZE + self.HEADER_GAP
        title_font = display_font(self.TITLE_SIZE)
        left = self.tracked(f"{self.title.set_name.upper()} POOL ", left, middle, title_font, SUBTLE)
        left = self.tracked(f"#{self.title.number} {self.title.label}", left, middle, title_font, GREEN)
        day_label = self.title.day.strftime("%A %b %-d").upper()
        right = self.width - self.PAD_X - self.tracked_width(day_label, title_font)
        self.tracked(day_label, right, middle, title_font, SUBTLE)
        self.draw_pips(right - self.DATE_GAP, middle)
        self.draw_builder(middle, left + self.HEADER_GAP)

    def draw_builder(self, middle: float, leftmost: float) -> None:
        avatar = round_avatar(self.title.avatar, px(self.AVATAR_SIZE))
        name = self.title.name.upper() if self.title.name else ""
        title_font = display_font(self.TITLE_SIZE)
        avatar_width = self.AVATAR_SIZE + self.BUILDER_GAP if avatar is not None else 0
        centered_width = avatar_width + self.tracked_width(name, title_font)
        left = max(leftmost, self.width / 2 - centered_width / 2)
        if avatar is not None:
            self.canvas.alpha_composite(avatar, (px(left), px(middle - self.AVATAR_SIZE / 2)))
            left += avatar_width
        if name:
            left = self.tracked(name, left, middle, title_font, TEXT) + self.BUILDER_GAP
        if self.title.votes > 0:
            self.tracked(vote_share(self.title.votes, self.title.total_votes).upper(), left, middle,
                         display_font(self.VOTES_SIZE), SUBTLE)

    def draw_pips(self, right: float, middle: float) -> None:
        sizes = [self.PIP_SIZE if ch.isupper() else round(self.PIP_SIZE * 0.75) for ch in self.title.colors or "C"]
        left = right - sum(pip_diameter(size) for size in sizes) - self.PIP_GAP * (len(sizes) - 1)
        for ch, size in zip(self.title.colors or "C", sizes):
            self.draw_pip(ch.upper(), size, left, middle)
            left += pip_diameter(size) + self.PIP_GAP

    def draw_pip(self, color: str, size: int, left: float, middle: float) -> None:
        diameter = pip_diameter(size)
        top = middle - diameter / 2
        shadow = (px(left - 0.06 * size), px(top + 0.07 * size), px(left + diameter), px(top + diameter + 0.07 * size))
        self.draw.ellipse(shadow, fill=PIP_INK)
        box = (px(left), px(top), px(left + diameter), px(top + diameter))
        self.draw.ellipse(box, fill=PIP_FILLS.get(color, PIP_FILLS["C"]))
        glyph = MANA_GLYPHS.get(color, MANA_GLYPHS["C"])
        center = (px(left + diameter / 2), px(middle))
        self.draw.text(center, glyph, font=mana_font(round(size * 0.95)), fill=PIP_INK, anchor="mm")

    def draw_pile(self, pile: Pile, left: int) -> None:
        count = str(sum(entry.copies for entry in pile.entries))
        header_middle = self.piles_top + self.COLUMN_HEADER_H / 2
        center = left + CARD_W / 2
        count_font = num_font(self.COUNT_SIZE)
        self.draw.text((px(center), px(header_middle)), count, font=count_font, fill=TEXT, anchor="mm")
        if pile.key == LAND_PILE:
            glyph_left = center + self.draw.textlength(count, font=count_font) / SCALE / 2 + 6
            self.draw.text((px(glyph_left), px(header_middle)), LAND_GLYPH, font=mana_font(self.LAND_GLYPH_SIZE),
                           fill=TEXT, anchor="lm")
        cards_top = self.piles_top + self.COLUMN_HEADER_H + self.COLUMN_HEADER_GAP
        for depth, entry in enumerate(pile.entries):
            self.draw_card(entry, left, cards_top + depth * STACK_REVEAL)

    def draw_card(self, entry: DeckEntry, left: int, top: int) -> None:
        self.canvas.alpha_composite(card_shadow(), (px(left) - SHADOW_MARGIN, px(top - 2) - SHADOW_MARGIN))
        image = self.images.get(entry.image)
        if image is not None:
            self.canvas.alpha_composite(image, (px(left), px(top)))
        else:
            box = (px(left), px(top), px(left + CARD_W), px(top + CARD_H))
            self.draw.rounded_rectangle(box, radius=px(CARD_W * 0.045), fill=TILE)
            self.draw.text((px(left + 8), px(top + 6)), entry.name, font=body_font(12), fill=TEXT)
        if entry.copies > 1:
            self.canvas.alpha_composite(copies_badge(entry.copies), (px(left), px(top)))

    def draw_footer(self) -> None:
        font = display_font(self.FOOTER_SIZE)
        label = SITE_LABEL.upper()
        right = self.width - self.PAD_X + self.FOOTER_OVERHANG
        self.tracked(label, right - self.tracked_width(label, font), self.footer_top + self.FOOTER_SIZE / 2, font,
                     SUBTLE)

    def tracked(self, text: str, left: float, middle: float, font: ImageFont.FreeTypeFont, fill) -> float:
        tracking = font.size * self.TRACKING
        x = px(left)
        for char in text:
            self.draw.text((x, px(middle)), char, font=font, fill=fill, anchor="lm")
            x += self.draw.textlength(char, font=font) + tracking
        return x / SCALE

    def tracked_width(self, text: str, font: ImageFont.FreeTypeFont) -> float:
        tracking = font.size * self.TRACKING
        return (sum(self.draw.textlength(char, font=font) for char in text) + tracking * len(text)) / SCALE


SHADOW_MARGIN = 6 * SCALE * 2


def px(value: float) -> int:
    return round(value * SCALE)


def stack_height(cards: int) -> int:
    return (cards - 1) * STACK_REVEAL + CARD_H


def pip_diameter(size: int) -> float:
    return size * 0.95 * 1.3


@lru_cache(maxsize=1)
def card_shadow() -> Image.Image:
    width, height = px(CARD_W), px(CARD_H)
    shadow = Image.new("RGBA", (width + SHADOW_MARGIN * 2, height + SHADOW_MARGIN * 2), (0, 0, 0, 0))
    box = (SHADOW_MARGIN, SHADOW_MARGIN, SHADOW_MARGIN + width, SHADOW_MARGIN + height)
    ImageDraw.Draw(shadow).rounded_rectangle(box, radius=px(CARD_W * 0.045), fill=(0, 0, 0, 153))
    return shadow.filter(ImageFilter.GaussianBlur(px(3)))


def framed_card(image: Image.Image) -> Image.Image:
    mask = Image.new("L", image.size, 0)
    radius = px(CARD_W * 0.045)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, image.width - 1, image.height - 1), radius=radius, fill=255)
    image.putalpha(mask)
    outline = Image.new("RGBA", image.size, (0, 0, 0, 0))
    ImageDraw.Draw(outline).rounded_rectangle(
        (0, 0, image.width - 1, image.height - 1), radius=radius, outline=(255, 255, 255, 26), width=SCALE,
    )
    image.alpha_composite(outline)
    return image


@lru_cache(maxsize=16)
def copies_badge(copies: int) -> Image.Image:
    font = body_font(round(CARD_W * 0.09), "Bold")
    layer = Image.new("RGBA", (px(CARD_W), px(CARD_W * 0.3)), (0, 0, 0, 0))
    right = px(CARD_W - CARD_W * 0.06)
    ImageDraw.Draw(layer).text((right, line_box_baseline(font, px(CARD_W * 0.052))), f"x{copies}", font=font,
                               fill=BADGE, anchor="rs")
    for offset_y, blur in ((0, 1.0), (0, 1.0), (0.7, 1.7)):
        layer = with_drop_shadow(layer, px(offset_y), px(blur))
    return layer


def line_box_baseline(font: ImageFont.FreeTypeFont, top: int) -> int:
    ascent, descent = font.getmetrics()
    half_leading = (font.size - ascent - descent) / 2
    return round(top + half_leading + ascent)


def with_drop_shadow(layer: Image.Image, offset_y: int, blur: int) -> Image.Image:
    shadow = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    shadow.putalpha(layer.getchannel("A"))
    shadow = shadow.filter(ImageFilter.GaussianBlur(blur / 2))
    shadowed = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    shadowed.alpha_composite(shadow, (0, offset_y))
    shadowed.alpha_composite(layer)
    return shadowed


def round_avatar(avatar: bytes | None, size: int) -> Image.Image | None:
    if not avatar:
        return None
    try:
        image = Image.open(io.BytesIO(avatar)).convert("RGBA").resize((size, size), Image.LANCZOS)
    except OSError:
        return None
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    image.putalpha(mask)
    return image


@lru_cache(maxsize=8)
def set_glyph(set_code: str, size: int) -> Image.Image | None:
    path = SYMBOLS_DIR / f"{set_code.lower()}.png"
    if not path.exists():
        return None
    return Image.open(path).convert("RGBA").resize((px(size), px(size)), Image.LANCZOS)


@lru_cache(maxsize=8)
def display_font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_DISPLAY), px(size))


@lru_cache(maxsize=8)
def body_font(size: int, weight: str = "Medium") -> ImageFont.FreeTypeFont:
    font = ImageFont.truetype(str(FONT_BODY), px(size))
    font.set_variation_by_name(weight)
    return font


@lru_cache(maxsize=4)
def num_font(size: int) -> ImageFont.FreeTypeFont:
    font = ImageFont.truetype(str(FONT_NUM), px(size))
    font.set_variation_by_name("Regular")
    return font


@lru_cache(maxsize=8)
def mana_font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_MANA), px(size))
