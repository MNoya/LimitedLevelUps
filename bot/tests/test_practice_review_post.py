import asyncio
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from bot.config import settings
from bot.models import PodDraftEvent
from bot.services import practice_review_post
from bot.services.pod_practice import PRACTICE_RUNS
from bot.services.pod_schedule import SCHEDULE_TZ
from bot.services.practice_review_post import add_pod_players, open_practice_review, refresh_practice_review
from bot.tasks import pod_daily_poll


@pytest.mark.parametrize("name, opened", [("FRA Dec 22 ALC Practice", 1), ("FRA Dec 22 Bonus Pod", 0)])
def test_only_a_practice_pod_opens_a_review_post(session, monkeypatch, name, opened):
    monkeypatch.setattr(settings, "discord_guild_id", 1)
    monkeypatch.setattr(practice_review_post, "resolve_announcement_standings", _one_player_standings)
    forum = _review_forum()
    guild = SimpleNamespace(id=1, roles=[], forums=[SimpleNamespace(name="level-up-resources"), forum])
    bot = SimpleNamespace(get_guild=lambda guild_id: guild)
    event_id = _seed_pod(session, name)

    asyncio.run(open_practice_review(bot, event_id))

    assert forum.create_thread.await_count == opened


@pytest.mark.parametrize("signed_off_first", [True, False])
def test_the_review_link_follows_the_sign_off_whichever_is_ready_first(session, monkeypatch, signed_off_first):
    event_id = _seed_pod(session, "FRA Dec 22 ALC Practice")
    pod_thread = SimpleNamespace(guild=None, send=AsyncMock())
    fetch_thread = AsyncMock(return_value=pod_thread)
    monkeypatch.setattr(pod_daily_poll.pod_launch, "fetch_pod_thread", fetch_thread)
    monkeypatch.setattr(practice_review_post, "fetch_pod_thread", fetch_thread)
    monkeypatch.setattr(pod_daily_poll, "release_play_again", AsyncMock())
    monkeypatch.setattr(pod_daily_poll, "open_practice_review", AsyncMock(return_value="https://review"))
    bot = SimpleNamespace()

    async def finish_pod():
        steps = [
            lambda: pod_daily_poll.post_play_again_prompt(bot, event_id, None),
            lambda: pod_daily_poll.follow_up_podium(bot, event_id, None),
        ]
        for step in steps if signed_off_first else reversed(steps):
            await step()

    asyncio.run(finish_pod())

    sign_off, review_link = pod_thread.send.await_args_list
    assert "embed" in sign_off.kwargs
    assert "https://review" in review_link.args[0]


@pytest.mark.parametrize("sibling, title", [
    ("FRA Dec 22 Early Pod 2", "FRA Dec 22 ALC Practice #3"),
    ("FRA Dec 22 ALC Practice #3 2", "FRA Dec 22 ALC Practice #3 1"),
])
def test_the_title_keeps_the_table_number_only_beside_a_second_practice_table(session, monkeypatch, sibling, title):
    monkeypatch.setattr(settings, "discord_guild_id", 1)
    monkeypatch.setattr(practice_review_post, "resolve_announcement_standings", _one_player_standings)
    forum = _review_forum()
    bot = SimpleNamespace(get_guild=lambda guild_id: SimpleNamespace(id=1, roles=[], forums=[forum]))
    event_id = _seed_pod(session, "FRA Dec 22 ALC Practice #3 1")
    _seed_pod(session, sibling)

    asyncio.run(open_practice_review(bot, event_id))

    assert forum.create_thread.await_args.kwargs["name"] == title


def test_a_late_deck_updates_the_card_of_the_pod_it_belongs_to(session, monkeypatch):
    monkeypatch.setattr(settings, "discord_guild_id", 1)
    monkeypatch.setattr(practice_review_post, "resolve_announcement_standings", _one_player_standings)
    card, other_card = _review_card(), _review_card()
    guild = SimpleNamespace(id=1, me=SimpleNamespace(id=BOT_ID))
    forum = _review_forum()
    forum.threads = [
        _review_thread(guild, "FRA Dec 22 ALC Practice #2", other_card),
        _review_thread(guild, "FRA Dec 22 ALC Practice", card),
    ]
    guild.forums = [forum]
    event_id = _seed_pod(session, "FRA Dec 22 ALC Practice")

    asyncio.run(refresh_practice_review(SimpleNamespace(get_guild=lambda guild_id: guild), event_id))

    assert card.edit.await_count == 1
    assert other_card.edit.await_count == 0



def test_only_pod_players_with_the_practice_role_are_added(monkeypatch):
    displays = {"finkel": {"discord_id": "1"}, "lsv": {"discord_id": "2"}, "unlinked": {"discord_id": None}}
    monkeypatch.setattr(practice_review_post, "load_participant_displays", lambda event_id: displays)
    run = PRACTICE_RUNS[0]
    role = SimpleNamespace(name=run.role_name, members=[SimpleNamespace(id=1), SimpleNamespace(id=3)])
    thread = SimpleNamespace(id=1, add_user=AsyncMock())

    asyncio.run(add_pod_players(thread, SimpleNamespace(roles=[role]), "event", run))

    assert [call.args[0].id for call in thread.add_user.await_args_list] == [1]


BOT_ID = 7


def _review_card():
    return SimpleNamespace(
        author=SimpleNamespace(id=BOT_ID), flags=SimpleNamespace(components_v2=True), edit=AsyncMock(),
    )


def _review_thread(guild, name, card):
    async def history(**_kwargs):
        yield card

    starter = SimpleNamespace(edit=AsyncMock())
    return SimpleNamespace(
        id=1, name=name, owner_id=BOT_ID, guild=guild, history=history, get_partial_message=lambda message_id: starter,
    )


async def _one_player_standings(event_id):
    champion = SimpleNamespace(player_name="Finkel", rank=1, wins=3, losses=0)
    return [champion], []


def _review_forum():
    post = SimpleNamespace(thread=AsyncMock())
    return SimpleNamespace(name="🥇-alc-pod-review", create_thread=AsyncMock(return_value=post))


def _seed_pod(session, name):
    event_time = datetime(2026, 12, 22, 18, 0, tzinfo=SCHEDULE_TZ)
    event = PodDraftEvent(
        event_date=event_time.date(), event_time=event_time, set_code="FRA", name=name,
        draftmancer_session="sess", discord_thread_id="123", socket_status="complete", kind="tournament",
    )
    session.add(event)
    session.commit()
    return event.id
