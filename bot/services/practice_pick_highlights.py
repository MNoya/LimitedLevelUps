"""The two pick messages under a practice review: strong cards taken late and a close call between two"""
from __future__ import annotations

import logging
from collections.abc import Iterable
from dataclasses import dataclass

import discord
import requests
from discord import ui

from bot.config import USER_AGENT, settings
from bot.discord_helpers import ordinal
from bot.services.pod_drafts import pod_page_url
from bot.services.pod_review_stats import CardRef, CloseCall, LateCard

log = logging.getLogger(__name__)

MSG_LATE_CARDS_TITLE = "### 🎁 Late Gifts"
MSG_CLOSE_CALL_TITLE = "### 🤔 What's the Pick?"


@dataclass(frozen=True)
class SeatedPlayer:
    name: str
    slug: str | None


@dataclass(frozen=True)
class Highlight:
    view: ui.LayoutView
    reactions: tuple[str, ...] = ()


@dataclass(frozen=True)
class PickHighlights:
    pod_name: str
    player_by_seat: dict[str, SeatedPlayer]
    images: dict[CardRef, str]

    def late_cards(self, late_cards: tuple[LateCard, ...]) -> Highlight:
        items: list[ui.Item] = []
        for late in late_cards:
            thumbnail = ui.Thumbnail(self._image(late.card))
            items.append(ui.Section(ui.TextDisplay(self._late_card_text(late)), accessory=thumbnail))
        return Highlight(_card(MSG_LATE_CARDS_TITLE, items))

    def close_call(self, call: CloseCall) -> Highlight:
        player = self.player_by_seat[call.seat]
        link = self._pick_link(player, call.pack, call.pick)
        gallery = ui.MediaGallery()
        for card in sorted((call.taken, call.passed), key=lambda option: option.name):
            gallery.add_item(media=self._image(card), description=card.name)
        answer = ui.TextDisplay(f"{link} **{player.name}** → ||{call.taken.name}||")
        return Highlight(_card(MSG_CLOSE_CALL_TITLE, [gallery, answer]), reactions=("⬅️", "➡️"))

    def _late_card_text(self, late: LateCard) -> str:
        shown_passes = 4
        rank = "Best" if late.rank_in_pack == 1 else f"{ordinal(late.rank_in_pack)} best"
        opener = self.player_by_seat[late.passes[0].seat]
        opened_pack = self._pick_link(opener, late.pack, 1, label="the pack")
        lines = [f"**{late.card.name}**", f"{rank} in {opened_pack} → {ordinal(late.pick)} pick"]
        for pick, passed in enumerate(late.passes[:shown_passes], start=1):
            lines.append(f"-# P{late.pack}P{pick} {self.player_by_seat[passed.seat].name} → {passed.taken}")
        hidden_passes = len(late.passes) - shown_passes
        if hidden_passes > 0:
            lines.append(f"-# +{hidden_passes} more")
        taker = self.player_by_seat[late.seat]
        lines.append(f"{self._pick_link(taker, late.pack, late.pick)} **{taker.name}**")
        return "\n".join(lines)

    def _pick_link(self, player: SeatedPlayer, pack: int, pick: int, label: str | None = None) -> str:
        label = label or f"P{pack}P{pick}"
        if player.slug is None:
            return label
        return f"[{label}]({pod_page_url(self.pod_name)}/{player.slug}/{pack}/{pick})"

    def _image(self, card: CardRef) -> str:
        return self.images.get(card) or card_back_url()


def card_back_url() -> str:
    return f"{settings.public_site_url.rstrip('/')}/platforms/cardback.png"


def fetch_card_images(cards: Iterable[CardRef]) -> dict[CardRef, str]:
    """Looked up by name because the draft log's collector numbers point at whichever alternate art was opened"""
    wanted = list(dict.fromkeys(cards))
    identifiers = [{"set": card.set_code, "name": _front_face(card.name)} for card in wanted]
    try:
        response = requests.post(
            "https://api.scryfall.com/cards/collection", json={"identifiers": identifiers},
            headers={"user-agent": USER_AGENT, "accept": "application/json"}, timeout=15,
        )
        response.raise_for_status()
        found = response.json()["data"]
    except (requests.RequestException, ValueError, KeyError):
        log.warning("practice review: card images failed to load", exc_info=True)
        return {}
    image_by_card = {}
    for card in found:
        faces = card.get("card_faces") or [{}]
        uris = card.get("image_uris") or faces[0].get("image_uris") or {}
        image_by_card[(card["set"], _front_face(card["name"]))] = uris.get("normal")
    images = {}
    for card in wanted:
        image = image_by_card.get((card.set_code, _front_face(card.name)))
        if image:
            images[card] = image
    return images


def _front_face(name: str) -> str:
    return name.split("//")[0].strip()


def _card(title: str, items: list[ui.Item]) -> ui.LayoutView:
    container = ui.Container(accent_colour=discord.Color.green())
    container.add_item(ui.TextDisplay(title))
    for item in items:
        container.add_item(item)
    view = ui.LayoutView(timeout=None)
    view.add_item(container)
    return view
