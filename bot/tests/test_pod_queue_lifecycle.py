import asyncio
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from bot.commands import pod_queue
from bot.commands import pod_rally as pod_rally_command
from bot.commands.pod_queue import DraftLauncherView
from bot.commands.pod_rally import PostedRally
from bot.commands.test_group import HALL_OF_FAME
from bot.models import PodDraftEvent, PodSignal
from bot.services import pod_launch, pod_queue_line, pod_rally, pod_signals
from bot.services.pod_queue_line import QueueChatLines
from bot.services.pod_queue_vote import QueueVotes, build_vote_embed
from bot.services.pod_rally import KIND_GATHERING, RallyTarget
from bot.services.pod_table_trim import Seat
from bot.services.pod_schedule import ALC_PRACTICE_ROLE_NAME, CHAT_ANNOUNCE_MARKER, POD_QUEUE_ROLE_NAME

CARD_ID = "9001"
THREAD_ID = "9001"
BOT_ID = 1
OPENED_AT = datetime(2026, 12, 10, 15, 0, tzinfo=timezone.utc)


@pytest.fixture
def queue_id(session):
    signal = PodSignal(
        kind=pod_signals.KIND_QUEUE, bucket=pod_signals.QUEUE_BUCKET, guild_id="7", channel_id="70",
        message_id=CARD_ID, discussion_thread_id=THREAD_ID, signal_date=date(2026, 12, 10),
        status=pod_signals.STATUS_OPEN, set_code="FRA", opened_by="11", notify_role=POD_QUEUE_ROLE_NAME,
        created_at=OPENED_AT,
    )
    session.add(signal)
    session.commit()
    return signal.id


def test_started_pod_keeps_the_card_and_thread_of_its_queue(session, queue_id):
    queue = pod_launch.queue_snapshot_sync(queue_id)

    event_id = pod_launch._record_queue_pod_sync(queue, "FRA", OPENED_AT, "FRA Dec 10 Bonus Pod", THREAD_ID)

    event = session.get(PodDraftEvent, event_id)
    started = pod_launch.queue_snapshot_sync(queue_id)
    assert (event.discord_thread_id, event.card_message_id) == (THREAD_ID, CARD_ID)
    assert started.event_id == event_id
    assert started.thread_id is None


def test_a_reopened_queue_keeps_only_the_players_who_came_to_the_lobby(session, queue_id):
    for discord_id, name in zip(("11", "12", "13"), HALL_OF_FAME):
        pod_launch.set_membership_sync(CARD_ID, pod_signals.QUEUE_BUCKET, discord_id, name)
    event_id = _called_pod(queue_id)

    removed_ids = pod_launch.reopen_queue_sync(queue_id, {"11": HALL_OF_FAME[0], "14": HALL_OF_FAME[3]})

    queue = pod_launch.queue_snapshot_sync(queue_id)
    assert queue.is_open
    assert set(queue.player_ids) == {"11", "14"}
    assert set(removed_ids) == {"12", "13"}
    assert (queue.thread_id, queue.event_id) == (THREAD_ID, None)
    assert session.get(PodDraftEvent, event_id) is None


def test_reopening_closes_the_lobby_and_tells_both_groups_of_players(queue_id, monkeypatch):
    for discord_id, name in zip(("11", "12"), HALL_OF_FAME):
        pod_launch.set_membership_sync(CARD_ID, pod_signals.QUEUE_BUCKET, discord_id, name)
    manager = SimpleNamespace(
        event_id=_called_pod(queue_id), has_left_the_lobby=False, ready_check_active=False,
        room_seats=AsyncMock(return_value=[Seat("u1", "Arena#1", "11")]),
        classified_session_users=AsyncMock(return_value=[("Arena#1", HALL_OF_FAME[0])]),
        abandon_session=AsyncMock(),
    )
    thread = FakeThread()
    monkeypatch.setattr(pod_queue, "_queue_thread", AsyncMock(return_value=thread))
    monkeypatch.setattr(pod_queue, "_request_renders", lambda bot, signal_id: None)

    ping = AsyncMock()
    monkeypatch.setattr(pod_queue.queue_chat_lines, "sync", ping)
    monkeypatch.setattr(pod_queue, "find_role", lambda guild, role_name: role_name)

    asyncio.run(pod_queue.reopen_queue(SimpleNamespace(get_guild=lambda guild_id: None), manager, queue_id))

    manager.abandon_session.assert_awaited_once()
    assert thread.sent == [pod_queue.queue_reopened_text(["12"], 1)]
    assert thread.name == pod_launch.queue_snapshot_sync(queue_id).name
    assert ping.await_args.kwargs == {"ping_role": POD_QUEUE_ROLE_NAME}
    assert not pod_launch.claim_one_more_ping_sync(queue_id, 0)


@pytest.mark.parametrize("other_format, reopens", [("FRA", False), ("TRK", True)])
def test_a_called_pod_stays_when_its_format_has_a_new_queue(session, queue_id, other_format, reopens):
    event_id = _called_pod(queue_id)
    session.add(PodSignal(
        kind=pod_signals.KIND_QUEUE, bucket=pod_signals.QUEUE_BUCKET, guild_id="7", channel_id="70",
        message_id="9100", signal_date=date(2026, 12, 10), status=pod_signals.STATUS_OPEN, set_code=other_format,
    ))
    session.commit()

    assert (pod_launch.reopenable_queue_id_sync(event_id) is not None) is reopens


def test_a_starting_draft_takes_its_players_off_open_queues(session, queue_id):
    for discord_id, name in zip(("11", "12", "13"), HALL_OF_FAME):
        pod_launch.set_membership_sync(CARD_ID, pod_signals.QUEUE_BUCKET, discord_id, name)

    departures = pod_launch.leave_open_queues_sync(["11", "13", "99"])

    assert [(departure.signal_id, departure.names) for departure in departures] == [
        (queue_id, (HALL_OF_FAME[0], HALL_OF_FAME[2])),
    ]
    queue = pod_launch.queue_snapshot_sync(queue_id)
    assert queue.is_open
    assert queue.player_ids == ["12"]


def test_a_queue_closes_when_its_last_player_starts_drafting(queue_id):
    pod_launch.set_membership_sync(CARD_ID, pod_signals.QUEUE_BUCKET, "11", HALL_OF_FAME[0])

    departures = pod_launch.leave_open_queues_sync(["11"])

    assert departures[0].emptied
    assert not pod_launch.queue_snapshot_sync(queue_id).is_open


@pytest.mark.parametrize("opener, set_code, reason", [
    ("99", "FRA", pod_launch.CONFLICT_SAME_FORMAT),
    ("11", "TRK", pod_launch.CONFLICT_OWN_QUEUE),
    ("99", "TRK", None),
])
def test_an_open_queue_blocks_its_format_and_its_opener(queue_id, opener, set_code, reason):
    conflict = pod_launch.queue_conflict_sync("7", opener, set_code, OPENED_AT)

    assert (conflict.reason if conflict is not None else None) == reason


def test_the_one_queue_limit_links_to_the_close_button_in_the_thread(queue_id):
    pod_launch.set_thread_message_sync(queue_id, "9002")

    conflict = pod_launch.queue_conflict_sync("7", "11", "TRK", OPENED_AT)

    assert conflict.url == f"https://discord.com/channels/7/{THREAD_ID}/9002"


def test_a_closed_queue_blocks_nobody(queue_id):
    pod_launch.expire_signal_sync(queue_id)

    assert pod_launch.queue_conflict_sync("7", "11", "FRA", OPENED_AT) is None


@pytest.mark.parametrize("starts_in, set_code, blocked", [
    (timedelta(hours=3), "TRK", True),
    (timedelta(hours=3, minutes=1), "TRK", False),
    (timedelta(minutes=10), "FRA", False),
    (timedelta(minutes=-10), "TRK", False),
])
def test_a_pod_starting_soon_blocks_queues_of_its_format(session, starts_in, set_code, blocked):
    _schedule_pod(session, "TRK", OPENED_AT + starts_in)

    conflict = pod_launch.queue_conflict_sync("7", "99", set_code, OPENED_AT)

    assert (conflict is not None) is blocked


def test_closing_a_queue_deletes_its_card_and_tells_the_players_still_waiting(queue_id, chat, monkeypatch):
    for discord_id, name in zip(("11", "12", "13"), HALL_OF_FAME):
        pod_launch.set_membership_sync(CARD_ID, pod_signals.QUEUE_BUCKET, discord_id, name)
    pod_launch.expire_signal_sync(queue_id)
    thread = FakeThread()
    deleted = []
    monkeypatch.setattr(pod_queue, "_queue_thread", AsyncMock(return_value=thread))
    monkeypatch.setattr(pod_queue, "sync_vote_card", AsyncMock())
    channel = SimpleNamespace(get_partial_message=lambda card_id: SimpleNamespace(
        delete=AsyncMock(side_effect=lambda: deleted.append(card_id))))
    monkeypatch.setattr(pod_queue, "fetch_channel", AsyncMock(return_value=channel))

    asyncio.run(pod_queue._close_queue(chat.bot, queue_id, "Closed", closer_id="11"))

    assert thread.sent == ["<@12> <@13> Closed"]
    assert thread.archived
    assert deleted == [int(CARD_ID)]


def test_a_queue_pings_for_more_players_only_once(queue_id):
    at_five = pod_launch.claim_one_more_ping_sync(queue_id, 30)
    at_seven = pod_launch.claim_one_more_ping_sync(queue_id, 30)

    assert (at_five, at_seven) == (True, False)


def test_a_queue_that_fills_fast_pings_nobody(session, queue_id):
    session.get(PodSignal, queue_id).created_at = datetime.now(timezone.utc)
    session.commit()

    assert pod_launch.claim_one_more_ping_sync(queue_id, 30) is False


@pytest.mark.parametrize("notify_role, name", [
    (POD_QUEUE_ROLE_NAME, "FRA Dec 10 Pod Draft Queue"),
    (ALC_PRACTICE_ROLE_NAME, "FRA Dec 10 ALC Practice Queue"),
])
def test_queue_name_says_what_it_is_for(session, queue_id, notify_role, name):
    session.get(PodSignal, queue_id).notify_role = notify_role
    session.commit()

    assert pod_launch.queue_snapshot_sync(queue_id).name == name


@pytest.mark.parametrize("scheduled_in, pings", [(None, True), (timedelta(hours=4), False)])
def test_only_a_start_now_queue_notifies_by_default(scheduled_in, pings):
    when = datetime.now(timezone.utc) + scheduled_in if scheduled_in is not None else None

    async def build():
        return DraftLauncherView(scheduled_time=when)

    assert asyncio.run(build()).ping_on_creation is pings


def test_chat_line_is_edited_until_chat_buries_it(queue_id, chat):
    lines = QueueChatLines()
    announcement = chat.post(f"Finkel {CHAT_ANNOUNCE_MARKER} {_card_url()}")
    asyncio.run(lines.sync(chat.bot, queue_id))
    first = chat.messages[-1]

    asyncio.run(lines.sync(chat.bot, queue_id))
    after_edit = list(chat.messages)
    for _ in range(9):
        lines._buried.note(int(CARD_ID))
    asyncio.run(lines.sync(chat.bot, queue_id))
    before_buried = list(chat.messages)
    lines._buried.note(int(CARD_ID))
    asyncio.run(lines.sync(chat.bot, queue_id))

    assert after_edit == before_buried == [announcement, first]
    assert first not in chat.messages
    assert chat.messages[0] is announcement
    assert len(chat.messages) == 2


def test_calling_for_the_queue_in_chat_moves_its_line_down(queue_id, chat):
    lines = QueueChatLines()
    asyncio.run(lines.sync(chat.bot, queue_id))
    message = chat.post("someone types !pod")

    asyncio.run(lines.sync(chat.bot, queue_id, to_bottom=True))

    assert chat.messages[0] is message
    assert len(chat.messages) == 2


def test_chat_line_goes_away_when_the_queue_closes(queue_id, chat):
    lines = QueueChatLines()
    asyncio.run(lines.sync(chat.bot, queue_id))

    pod_launch.expire_signal_sync(queue_id)
    asyncio.run(lines.sync(chat.bot, queue_id))

    assert chat.messages == []


@pytest.mark.parametrize("players, claimed", [(5, False), (6, True)])
def test_a_vote_can_only_start_a_queue_that_still_has_six(queue_id, players, claimed):
    _fill_queue(players)

    assert pod_launch.claim_fire_with_players_sync(queue_id, 6) is claimed


@pytest.mark.parametrize("notify_role, asked", [(POD_QUEUE_ROLE_NAME, True), (ALC_PRACTICE_ROLE_NAME, False)])
def test_only_a_normal_queue_votes_to_start_with_six(session, queue_id, monkeypatch, notify_role, asked):
    session.get(PodSignal, queue_id).notify_role = notify_role
    session.commit()
    _fill_queue(6)
    thread = FakeThread()
    monkeypatch.setattr(pod_queue, "_queue_thread", AsyncMock(return_value=thread))
    monkeypatch.setattr(pod_queue.pod_queue_vote, "open_vote_cards", AsyncMock(return_value=[]))

    asyncio.run(pod_queue.sync_vote_card(SimpleNamespace(user=SimpleNamespace(id=BOT_ID)), queue_id))

    assert bool(thread.sent) is asked


def test_votes_read_back_off_the_card_and_a_majority_starts():
    votes = QueueVotes()
    for voter in ("1", "2", "3"):
        votes = votes.toggled(voter, start=True)
    votes = votes.toggled("4", start=False)

    read = QueueVotes.read(build_vote_embed(votes, 6, 8))

    assert read == QueueVotes(start=("1", "2", "3"), wait=("4",))
    assert not read.starts(6)
    assert read.toggled("4", start=True).starts(6)
    assert read.toggled("3", start=True) == QueueVotes(start=("1", "2"), wait=("4",))
    assert read.kept_for(["1", "4"]) == QueueVotes(start=("1",), wait=("4",))


@pytest.mark.parametrize("players, first", [(6, "FRA Dec 10 Pod Draft Queue"), (5, "FRA Late Pod")])
def test_rally_leads_with_a_queue_that_can_start(monkeypatch, queue_id, players, first):
    _fill_queue(players)
    tonight = RallyTarget(KIND_GATHERING, "FRA Late Pod", "url", yes=3, event_time=OPENED_AT + timedelta(hours=6))
    monkeypatch.setattr(pod_rally, "_pending_pod_targets_sync", lambda guild_id, now: [tonight])

    assert pod_rally.gathering_targets_sync("7")[0].name == first


def test_rally_inside_the_queue_thread_is_for_that_queue(queue_id):
    _fill_queue(2)

    target = pod_rally.thread_pod_target_sync("7", int(THREAD_ID))

    assert (target.url, target.yes) == (_card_url(), 2)


def test_a_call_for_the_queue_says_started_once_its_pod_drafts(queue_id, chat, monkeypatch):
    queue = pod_launch.queue_snapshot_sync(queue_id)
    call = chat.post("needs 2 more players")
    other = chat.post("another pod needs players")
    monkeypatch.setattr(pod_rally_command, "_LAST_RALLY", {
        1: PostedRally(None, queue_id, queue.name, call),
        2: PostedRally(None, "another-queue", "Other", other),
    })
    event_id = pod_launch._record_queue_pod_sync(queue, "FRA", OPENED_AT, "FRA Dec 10 Bonus Pod", THREAD_ID)

    asyncio.run(pod_rally_command.finish_rally_on_start(chat.bot, event_id, 6, "https://thread"))

    assert "started with" in call.content
    assert other.content == "another pod needs players"


def test_idle_teardown_reaches_the_card(monkeypatch, queue_id):
    closed = []

    async def record(_bot, signal_id):
        closed.append(signal_id)

    monkeypatch.setattr(pod_launch, "_bot", object())
    monkeypatch.setattr(pod_launch, "_QUEUE_IDLE_HOOK", record)

    asyncio.run(pod_launch.fire_queue_teardown(queue_id))

    assert closed == [queue_id]


@pytest.fixture
def chat(monkeypatch):
    channel = FakeChat()
    monkeypatch.setattr(pod_queue_line, "resolve_pod_chat_channel", lambda bot: channel)
    return channel


class FakeChat:
    def __init__(self):
        self.id = 80
        self.messages = []
        self.bot = SimpleNamespace(user=SimpleNamespace(id=BOT_ID))

    def post(self, content):
        message = FakeMessage(self, content)
        self.messages.append(message)
        return message

    async def send(self, content, **_kwargs):
        return self.post(content)

    async def history(self, limit):
        for message in reversed(self.messages[-limit:]):
            yield message


class FakeMessage:
    def __init__(self, chat, content):
        self.chat = chat
        self.content = content
        self.author = SimpleNamespace(id=BOT_ID)

    async def edit(self, content, **_kwargs):
        self.content = content

    async def delete(self):
        self.chat.messages.remove(self)


class FakeThread:
    def __init__(self):
        self.sent = []
        self.archived = False
        self.name = None
        self.parent = SimpleNamespace(threads=[])

    async def send(self, content=None, **_kwargs):
        self.sent.append(content)

    async def edit(self, archived=False, name=None):
        self.archived = archived
        self.name = name


def _called_pod(queue_id):
    pod_launch.claim_fire_sync(queue_id)
    queue = pod_launch.queue_snapshot_sync(queue_id)
    return pod_launch._record_queue_pod_sync(queue, "FRA", OPENED_AT, "FRA Dec 10 Bonus Pod", THREAD_ID)


def _schedule_pod(session, set_code, event_time):
    event = PodDraftEvent(
        name=f"{set_code} Pod", set_code=set_code, event_time=event_time, event_date=event_time.date(),
        socket_status="pending", draftmancer_session="s", discord_thread_id="9002",
    )
    session.add(event)
    session.flush()
    session.add(PodSignal(
        kind=pod_signals.KIND_SCHEDULED, bucket=pod_signals.SCHEDULED_BUCKET, guild_id="7", channel_id="70",
        message_id="9002", signal_date=event_time.date(), slot_time=event_time, status=pod_signals.STATUS_FIRED,
        event_id=event.id,
    ))
    session.commit()


def _fill_queue(players):
    for seat in range(players):
        pod_launch.set_membership_sync(CARD_ID, pod_signals.QUEUE_BUCKET, f"player-{seat}", HALL_OF_FAME[seat])


def _card_url():
    return f"https://discord.com/channels/7/70/{CARD_ID}"
