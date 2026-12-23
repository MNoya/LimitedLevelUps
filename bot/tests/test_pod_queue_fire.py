import asyncio
from types import SimpleNamespace

import pytest

from bot.commands import pod_queue


@pytest.mark.parametrize("player_count, fires", [(5, False), (7, False), (8, True)])
def test_queue_fires_at_a_full_pod(monkeypatch, player_count, fires):
    monkeypatch.setattr(pod_queue.pod_launch, "claim_fire_sync", lambda signal_id: True)
    result = SimpleNamespace(joined=True, state=SimpleNamespace(count=player_count, signal_id="s1"))

    fired = asyncio.run(pod_queue._claim_fire_if_ready(result))

    assert fired is fires
