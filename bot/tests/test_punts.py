import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from sqlalchemy import func, select

from bot.commands.punt import punt
from bot.commands.test_group import HALL_OF_FAME
from bot.models import Player, Punt
from bot.services.elapsed import elapsed_parts, exact_elapsed_parts
from bot.services.punts import last_server_punt, record_punt
from bot.services.self_reported_events import get_or_create_player


def test_record_punt_numbers_and_times_each_punt_across_the_server(session):
    player = add_player(session, "1", HALL_OF_FAME[0])
    other = add_player(session, "2", HALL_OF_FAME[1])
    start = datetime(2026, 11, 1, 20, tzinfo=timezone.utc)

    first = add_punt(session, player.id, "m1", start)
    second = add_punt(session, other.id, "m2", start + timedelta(days=3))
    third = add_punt(session, player.id, "m3", start + timedelta(days=3, hours=5))
    last = last_server_punt(session)

    assert (first.number, first.since_previous) == (1, None)
    assert (second.number, second.since_previous) == (2, timedelta(days=3))
    assert (third.number, third.since_previous) == (3, timedelta(hours=5))
    assert (last.number, last.created_at, last.punter) == (3, start + timedelta(days=3, hours=5), HALL_OF_FAME[0])


def test_elapsed_parts_show_minutes_under_an_hour_hours_under_48_and_days_after():
    spans = [
        timedelta(seconds=40),
        timedelta(minutes=25, seconds=50),
        timedelta(hours=1),
        timedelta(days=1, hours=5, minutes=30),
        timedelta(hours=47, minutes=59),
        timedelta(hours=48),
        timedelta(days=3, hours=20),
    ]

    results = [elapsed_parts(span) for span in spans]

    assert results == [
        [],
        [(25, "minute")],
        [(1, "hour")],
        [(29, "hour")],
        [(47, "hour")],
        [(2, "day")],
        [(3, "day")],
    ]


def test_exact_elapsed_parts_keep_days_hours_and_minutes_that_are_not_zero():
    spans = [
        timedelta(seconds=40),
        timedelta(minutes=7),
        timedelta(days=3, minutes=7),
        timedelta(days=1, hours=2, minutes=3),
    ]

    results = [exact_elapsed_parts(span) for span in spans]

    assert results == [[], [(7, "minute")], [(3, "day"), (7, "minute")], [(1, "day"), (2, "hour"), (3, "minute")]]


def test_punt_without_description_or_image_records_nothing(session):
    ctx = fake_ctx(discord_id="42", name=HALL_OF_FAME[2], attachments=[])

    asyncio.run(punt.callback(ctx, description="   "))

    session.expire_all()
    assert session.execute(select(func.count(Punt.id))).scalar() == 0
    assert session.execute(select(func.count(Player.id))).scalar() == 0
    ctx.reply.assert_awaited_once()


def test_punt_with_description_records_it_with_the_message_ref(session):
    ctx = fake_ctx(discord_id="42", name=HALL_OF_FAME[3], attachments=[punt_image()])

    asyncio.run(punt.callback(ctx, description="attacked into an open mana Settle"))

    session.expire_all()
    saved = session.execute(select(Punt)).scalar_one()
    assert (saved.description, saved.source_message_id, saved.image_url) == (
        "attacked into an open mana Settle",
        "900",
        "https://cdn.discordapp.com/attachments/1/2/punt.png?ex=1",
    )


def test_punt_with_only_an_image_records_it(session):
    ctx = fake_ctx(discord_id="42", name=HALL_OF_FAME[4], attachments=[punt_image()])

    asyncio.run(punt.callback(ctx, description=""))

    session.expire_all()
    saved = session.execute(select(Punt)).scalar_one()
    assert (saved.description, saved.image_url) == (None, "https://cdn.discordapp.com/attachments/1/2/punt.png?ex=1")


def add_player(session, discord_id, name):
    player = get_or_create_player(
        session, discord_id=discord_id, discord_username=name, display_name=name, avatar_hash=None
    )
    session.commit()
    return player


def add_punt(session, player_id, message_id, created_at):
    recorded = record_punt(
        session,
        player_id=player_id,
        description="kept a one-lander",
        image_url=None,
        source_channel_id="10",
        source_message_id=message_id,
        created_at=created_at,
    )
    session.commit()
    return recorded


def fake_ctx(*, discord_id, name, attachments):
    author = SimpleNamespace(id=int(discord_id), name=name, display_name=name, avatar=None)
    message = SimpleNamespace(
        id=900,
        channel=SimpleNamespace(id=10),
        attachments=attachments,
        embeds=[],
        created_at=datetime(2026, 12, 1, tzinfo=timezone.utc),
    )
    return SimpleNamespace(author=author, message=message, reply=AsyncMock())


def punt_image():
    return SimpleNamespace(
        content_type="image/png", url="https://cdn.discordapp.com/attachments/1/2/punt.png?ex=1&width=400&height=300"
    )
