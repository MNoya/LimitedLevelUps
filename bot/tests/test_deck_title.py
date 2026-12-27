from __future__ import annotations

import logging
from types import SimpleNamespace

import pytest
import requests

from bot.services import deck_title as deck_title_module
from bot.services.deck_title import clean_title, deck_title, normalize_color_pairs, with_player_name
from bot.services.error_alerts import ErrorAlertHandler


@pytest.mark.parametrize("answer", ["", "NONE", "none\n", "x" * 81])
def test_unusable_answers_give_no_title(answer):
    assert clean_title(answer) is None


def test_title_fits_on_one_line():
    assert clean_title('"splash black for\n removal"') == "Splash black for removal"


@pytest.mark.parametrize(("title", "normalized"), [
    ("Selesnya: which cuts?", "GW: which cuts?"),
    ("Selesnia: which cuts?", "GW: which cuts?"),
    ("White Green: which cuts?", "GW: which cuts?"),
    ("green/white aggro?", "GW aggro?"),
    ("WG: which cuts?", "GW: which cuts?"),
    ("Splash Black and Green?", "Splash Black and Green?"),
    ("GWr Rescue Girl?", "GWr Rescue Girl?"),
])
def test_color_pairs_are_written_one_way(title, normalized):
    assert normalize_color_pairs(title) == normalized


@pytest.mark.parametrize(("title", "named"), [
    ("3 cuts?", "Finkel - 3 cuts?"),
    ("Living Library or Rank Rat?", "Finkel - Living Library or Rank Rat?"),
    ("GU: remaining cuts?", "GU: remaining cuts?"),
    ("GW aggro or GWr Rescue Girl?", "GW aggro or GWr Rescue Girl?"),
    ("Splinter Twin: 3 removal cuts?", "Splinter Twin: 3 removal cuts?"),
])
def test_the_player_is_named_when_no_colors_or_card_open_the_title(title, named):
    assert with_player_name(title, "Finkel") == named


@pytest.mark.parametrize("error", [
    requests.HTTPError(response=SimpleNamespace(status_code=429, text="limit reached")),
    requests.Timeout(),
    IndexError(),
    TypeError(),
])
def test_a_failed_title_is_logged_without_an_alert_in_discord(monkeypatch, error):
    def refuse(*args, **kwargs):
        raise error

    monkeypatch.setattr(deck_title_module, "ask_workers_ai", refuse)
    settings = SimpleNamespace(workers_ai_account_id="account", workers_ai_token="token")
    alerts = ErrorAlertHandler()
    logging.getLogger().addHandler(alerts)

    title = deck_title("any changes?", "Finkel", settings)

    logging.getLogger().removeHandler(alerts)
    assert title is None
    assert not alerts._pending
