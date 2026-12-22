"""What a finished pod's draft log says about its table: colors, first picks, what went late and a close call"""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from random import Random
from statistics import median

from bot.scripts.draftmancer_log import PASS_DIRS, SeatView, walk

COLORS = "WUBRG"


@dataclass(frozen=True)
class CardRef:
    name: str
    set_code: str


@dataclass(frozen=True)
class Pass:
    seat: str
    taken: str


@dataclass(frozen=True)
class LateCard:
    card: CardRef
    pack: int
    pick: int
    seat: str
    passes: tuple[Pass, ...]


@dataclass(frozen=True)
class CloseCall:
    pack: int
    pick: int
    seat: str
    taken: CardRef
    passed: CardRef


@dataclass(frozen=True)
class PodReviewStats:
    colors_by_seat: dict[str, str]
    first_pick_by_seat: dict[str, str]
    late_cards: tuple[LateCard, ...]
    close_call: CloseCall | None


def pod_review_stats(compact: dict, win_rates: dict[str, float]) -> PodReviewStats:
    seats = compact["seats"]
    colors_by_seat = {}
    for seat, deck in zip(seats, compact.get("decks") or []):
        colors_by_seat[seat] = _main_colors(compact["cards"], deck.get("main") or [])
    first_pick_by_seat = {}
    for view in walk(compact):
        if view.pack == 0 and view.pick == 1:
            first_pick_by_seat[seats[view.seat]] = compact["cards"][view.taken[0]]["n"]
    return PodReviewStats(
        colors_by_seat, first_pick_by_seat, _late_cards(compact, win_rates), _close_call(compact, win_rates),
    )


def _main_colors(cards: list[dict], main: list[int]) -> str:
    pips = Counter()
    for card_index in main:
        card = cards[card_index]
        if "Land" not in (card.get("type") or ""):
            pips.update(card.get("c") or [])
    main_colors = [color for color, _count in pips.most_common(2)]
    return "".join(sorted(main_colors, key=COLORS.index))


def _late_cards(compact: dict, win_rates: dict[str, float]) -> tuple[LateCard, ...]:
    late_from_pick = 5
    shown = 3
    views_by_booster: dict[tuple[int, int], list[SeatView]] = defaultdict(list)
    latest_by_name: dict[str, tuple[SeatView, int]] = {}
    for view in walk(compact):
        views_by_booster[_booster_of(compact, view)].append(view)
        if view.pick < late_from_pick:
            continue
        for card_index in view.taken:
            name = compact["cards"][card_index]["n"]
            if name in win_rates and (name not in latest_by_name or view.pick > latest_by_name[name][0].pick):
                latest_by_name[name] = (view, card_index)
    ranked = sorted(latest_by_name.items(), key=lambda entry: win_rates[entry[0]], reverse=True)
    late_cards = []
    for name, (view, card_index) in ranked[:shown]:
        booster_views = views_by_booster[_booster_of(compact, view)]
        passes = tuple(_pass_of(compact, earlier) for earlier in booster_views if earlier.pick < view.pick)
        late_cards.append(LateCard(
            card=_card_ref(compact, card_index), pack=view.pack + 1, pick=view.pick, seat=compact["seats"][view.seat],
            passes=passes,
        ))
    return tuple(late_cards)


def _close_call(compact: dict, win_rates: dict[str, float]) -> CloseCall | None:
    """A random first pick worth arguing over, seeded by the pod's session so a rebuilt post keeps its pick.

    It draws from packs with two bombs, which are likelier, and from close pairs of strong cards. A pod with
    neither shows its closest pair."""
    if not win_rates:
        return None
    median_rate = median(win_rates.values())
    bomb_rate, strong_rate = median_rate + 0.06, median_rate + 0.02
    close_gap = 0.02
    bomb_weight = 3
    worth_arguing, weights = [], []
    closest, smallest_gap = None, None
    for view in walk(compact):
        if view.pack > 0 or view.pick > 1:
            break
        taken = _card_ref(compact, view.taken[0])
        passed = _best_passed(compact, view, win_rates)
        if passed is None or taken.name not in win_rates:
            continue
        taken_rate, passed_rate = win_rates[taken.name], win_rates[passed.name]
        weaker_rate, gap = min(taken_rate, passed_rate), abs(taken_rate - passed_rate)
        call = CloseCall(view.pack + 1, view.pick, compact["seats"][view.seat], taken, passed)
        if weaker_rate >= bomb_rate:
            worth_arguing.append(call)
            weights.append(bomb_weight)
        elif weaker_rate >= strong_rate and gap <= close_gap:
            worth_arguing.append(call)
            weights.append(1)
        if smallest_gap is None or gap < smallest_gap:
            closest, smallest_gap = call, gap
    if worth_arguing:
        return Random(compact.get("sid")).choices(worth_arguing, weights)[0]
    return closest


def _best_passed(compact: dict, view: SeatView, win_rates: dict[str, float]) -> CardRef | None:
    best = None
    for card_index in view.booster:
        card = _card_ref(compact, card_index)
        if card_index in view.taken or card.name not in win_rates:
            continue
        if best is None or win_rates[card.name] > win_rates[best.name]:
            best = card
    return best


def _card_ref(compact: dict, card_index: int) -> CardRef:
    card = compact["cards"][card_index]
    return CardRef(card["n"], card["s"])


def _booster_of(compact: dict, view: SeatView) -> tuple[int, int]:
    opened_by = (view.seat - PASS_DIRS[view.pack] * (view.pick - 1)) % len(compact["seats"])
    return view.pack, opened_by


def _pass_of(compact: dict, view: SeatView) -> Pass:
    taken = " and ".join(compact["cards"][card_index]["n"] for card_index in view.taken)
    return Pass(compact["seats"][view.seat], taken)
