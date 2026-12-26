import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import discord
import pytest

from bot.models import PodDraftEvent, PodSignal
from bot.services import pod_signals
from bot.tasks import pod_thread_cleanup
from bot.tasks.pod_thread_cleanup import CanceledPodRef, canceled_pod_refs_sync

NOW = datetime(2026, 12, 26, 7, 0, tzinfo=timezone.utc)
CHANNEL_ID = 70
CARD_ID = 9001


@pytest.mark.parametrize("kind, status, has_event, deleted", [
    (pod_signals.KIND_SCHEDULED, pod_signals.STATUS_FIRED, False, True),
    (pod_signals.KIND_SCHEDULED, pod_signals.STATUS_FIRED, True, False),
    (pod_signals.KIND_QUEUE, pod_signals.STATUS_EXPIRED, False, True),
    (pod_signals.KIND_QUEUE, pod_signals.STATUS_FIRED, False, True),
    (pod_signals.KIND_QUEUE, pod_signals.STATUS_FIRED, True, False),
    (pod_signals.KIND_QUEUE, pod_signals.STATUS_OPEN, False, False),
    (pod_signals.KIND_POLL, pod_signals.STATUS_FIRED, False, False),
    (pod_signals.KIND_POLL, pod_signals.STATUS_EXPIRED, False, False),
])
def test_only_canceled_drafts_and_closed_queues_are_deleted(session, kind, status, has_event, deleted):
    _signal(session, kind, status, last_activity_at=NOW - timedelta(hours=10), has_event=has_event)

    refs = canceled_pod_refs_sync(NOW)

    assert refs == ([CanceledPodRef(CHANNEL_ID, CARD_ID, CARD_ID)] if deleted else [])


def test_a_draft_canceled_long_after_its_last_signup_is_still_found(session):
    _signal(
        session, pod_signals.KIND_SCHEDULED, pod_signals.STATUS_FIRED,
        last_activity_at=NOW - timedelta(days=9), slot_time=NOW + timedelta(days=1),
    )

    assert len(canceled_pod_refs_sync(NOW)) == 1


@pytest.mark.parametrize("quiet_for, deleted", [(timedelta(hours=5), True), (timedelta(minutes=20), False)])
def test_a_canceled_pod_with_a_live_conversation_is_kept(quiet_for, deleted):
    thread = MagicMock(spec=discord.Thread)
    thread.last_message_id = discord.utils.time_snowflake(NOW - quiet_for)
    thread.delete = AsyncMock()
    card = SimpleNamespace(delete=AsyncMock())
    channel = SimpleNamespace(get_partial_message=lambda message_id: card)
    bot = SimpleNamespace(fetch_channel=AsyncMock(return_value=thread), get_channel=lambda channel_id: channel)

    asyncio.run(pod_thread_cleanup._delete_canceled_pod(bot, CanceledPodRef(CHANNEL_ID, CARD_ID, CARD_ID), NOW))

    assert (thread.delete.await_count, card.delete.await_count) == (int(deleted), int(deleted))


def _signal(session, kind, status, *, last_activity_at, slot_time=None, has_event=False):
    event_id = None
    if has_event:
        event = PodDraftEvent(
            event_date=NOW.date(), event_time=NOW, set_code="FRA", name="FRA Dec 26 Late Pod",
            draftmancer_session="s-1", discord_thread_id=str(CARD_ID), socket_status="draft_done",
        )
        session.add(event)
        session.commit()
        event_id = event.id
    session.add(PodSignal(
        kind=kind, bucket=kind, guild_id="7", channel_id=str(CHANNEL_ID), message_id=str(CARD_ID),
        signal_date=NOW.date(), status=status, slot_time=slot_time, event_id=event_id,
        last_activity_at=last_activity_at,
    ))
    session.commit()
