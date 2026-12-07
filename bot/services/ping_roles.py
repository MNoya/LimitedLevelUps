"""Self-assignable ping roles — the single registry every guild reconciles against.

`PING_ROLES` is the source of truth: name, color, the toggle-menu blurb, and an optional slot_key the
role is tied to (for showing its local times and auto-granting on RSVP). `reconcile_ping_roles`
makes every guild match this list — creating missing roles, recoloring drift, and renaming in place
when a name moves to `aliases`. To rename a role, set the new `name` and list the old name in
`aliases`; the reconcile finds the existing role by the alias and renames it instead of orphaning it.

`MANAGED_ROLES` are bot-kept roles the same reconcile keeps present and correctly colored, but which
are never offered in the self-serve menu nor pushed below the Pod Drafters umbrella — their color is
meant to show on the wearer's name (the Set Champion award).

`AWARD_ROLES` are the six Set Awards, folded into `MANAGED_ROLES` as the one exception to that: they
carry a unicode icon and deliberately no color, because Discord resolves name color from the highest
role that sets one and skips colorless roles entirely. That is what lets a winner wear the award glyph
without losing the color they already had. `apply_award_roles` hands them over each ceremony.
"""
from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Awaitable, Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from pathlib import Path

import discord
from discord.components import Button, TextDisplay
from sqlalchemy import select

from bot import audit, emojis
from bot.config import settings
from bot.commands.messages import (
    MSG_ARENA_ALREADY_LINKED_NOTE,
    MSG_ARENA_BAD_FORMAT,
    MSG_ARENA_LINK_CTA,
    MSG_ARENA_LINKED,
    MSG_FORMAT_PREFERENCE_BUTTON,
    MSG_JOIN_LINE,
    MSG_POD_ROLE_GRANTED,
    MSG_MOCK_WELCOME,
    MSG_POD_WELCOME_BODY,
    MSG_POD_WELCOME_LEAD,
    MSG_REPLAY_LINK_PROMPT,
)
from bot.commands.pod_guide import render_pod_guide_embed_body
from bot.database import SessionLocal
from bot.discord_helpers import extract_avatar_hash, is_pod_coordination_channel, resolve_pod_chat_channel
from bot.models import Player
from bot.services import pod_format_interest as fi
from bot.services.pod_active_lobby import active_lobby_link_for
from bot.services.pod_drafts import (
    attach_arena_alias,
    declined_pod_roles_sync,
    dm_draft_link_enabled,
    draftmancer_url_for,
    full_arena_handle,
    player_arena_handle,
)
from bot.services.daily_sealed_post import DAILY_SEALED_ROLE_NAME
from bot.services.pod_replays import unlinked_first_finishers_sync
from bot.services.pod_roles import find_role, grant_pod_drafters, grant_role, revoke_roles, role_mention
from bot.services.pod_schedule import (
    ALC_PRACTICE_ROLE_NAME,
    EARLY_POD_ROLE_NAME,
    LATE_POD_ROLE_NAME,
    MOCK_DRAFT_ROLE_NAME,
    ORGANIZER_ROLE_NAME,
    POD_DRAFTERS_ROLE_NAME,
    POD_QUEUE_ROLE_NAME,
    SCHEDULE_TZ,
)
from bot.services.pod_signals import (
    SLOT_EARLY,
    SLOT_LATE,
    bucket_for_slot,
    slot_event_time,
    slot_role_name_for_event_time,
)
from bot.services.token_link_flow import start_link_17lands_flow
from bot.sets import preview_set_code, set_short_name_for


log = logging.getLogger(__name__)

QUEUE_GRANT_PING = "when it opens or needs more players"


@dataclass(frozen=True)
class PingRole:
    key: str
    name: str
    emoji: str
    blurb: str
    color: str | None = None
    aliases: tuple[str, ...] = ()
    slot_key: str | None = None
    auto_grant: bool = False
    grant_when: str = "at this time of day"


EARLY_POD_COLOR = "#5CA8E0"
LATE_POD_COLOR = "#9B8AE6"

PING_ROLES: tuple[PingRole, ...] = (
    PingRole("drafters", POD_DRAFTERS_ROLE_NAME, "llu", "Server-Wide Pod Announcements", color="#C0C0C0"),
    PingRole(
        "early", EARLY_POD_ROLE_NAME, "💫", "every day", color=EARLY_POD_COLOR,
        aliases=("Early Pods", "Early Pod Drafters", "Euro Pod Drafters"), slot_key=SLOT_EARLY, auto_grant=True,
    ),
    PingRole(
        "late", LATE_POD_ROLE_NAME, "☄️", "every day", color=LATE_POD_COLOR,
        aliases=("Late Pods", "Late Pod Drafters"), slot_key=SLOT_LATE, auto_grant=True,
    ),
    PingRole("queue", POD_QUEUE_ROLE_NAME, "⚡", "Daily Draft Sign-Ups", color="#FFAC33"),
    PingRole("alc", ALC_PRACTICE_ROLE_NAME, "🏆", "ALC Practice Pods", color="#FFFFFF"),
    PingRole(
        "mock", MOCK_DRAFT_ROLE_NAME, "🃏", "On-Demand Mock Drafts", color="#7FD1B9",
        auto_grant=True, grant_when="opening on demand",
    ),
    PingRole("latest", fi.LATEST_SET_ROLE_NAME, "🆕", "All Pods drafting the Latest Set", color="#e8e8e8"),
    PingRole("flashback", fi.FLASHBACK_ROLE_NAME, "flashback", "All Pods drafting any Past Sets", color="#B0C4DE"),
    PingRole("cube", fi.CUBE_ROLE_NAME, "cube", "All Pods drafting any Cube", color="#B0C4DE"),
)


@dataclass(frozen=True)
class ManagedRole:
    name: str
    color: str | None = None
    aliases: tuple[str, ...] = ()
    unicode_emoji: str | None = None


@dataclass(frozen=True)
class AwardRole:
    key: str
    name: str
    icon: str


AWARD_ROLES: tuple[AwardRole, ...] = (
    AwardRole("first_striker", "First Striker", "⚔️"),
    AwardRole("seize_the_day", "Seize the Day", "🔥"),
    AwardRole("climber", "The Climber", "🧗"),
    AwardRole("specialist", "The Specialist", "🎯"),
    AwardRole("revel_in_riches", "Revel in Riches", "💎"),
    AwardRole("mvp", "Most Valuable Pod-Drafter", "🚀"),
)


SET_CHAMPION_ROLE_NAME = "Set Champion"
SYNTHETIC_CHAMPION_TAG = f"**@{SET_CHAMPION_ROLE_NAME}**"
PRIOR_SET_CHAMPION_ROLE_NAME = "Prior Set Champion"
SET_CHAMPION_TITLE_COLOR = "#FFFFFF"
SET_SYMBOLS_DIR = Path(__file__).resolve().parents[2] / "frontend" / "public" / "set-symbols"
POD_CHAMPION_ROLE_NAME = "Pod Champion"
POD_CHAMPION_COLOR = "#E7A855"
POD_CHAMPION_EMOJI = "fleurdelis"
SYNTHETIC_POD_CHAMPION_TAG = f"**@{POD_CHAMPION_ROLE_NAME}**"
TOP_P0P1_CHALLENGER_ROLE_NAME = "Top P0P1 Challenger"
P0P1_COLOR = "#EFBF04"
FANTASY_CHAMPION_ROLE_NAME = "Fantasy Champion"

REMINDER_ROLE_NAME = "Reminder"
DAILY_SEALED_COLOR = "#7FB8D1"
REMINDER_COLOR = "#EFBF04"
P0P1_POLL_ROLE_NAME = "P0P1"

POD_CHAMPION_ROLE = ManagedRole(POD_CHAMPION_ROLE_NAME, POD_CHAMPION_COLOR)

MANAGED_ROLES: tuple[ManagedRole, ...] = (
    ManagedRole(SET_CHAMPION_ROLE_NAME, "#82CBFF", unicode_emoji="👑"),
    ManagedRole(PRIOR_SET_CHAMPION_ROLE_NAME, "#F1C40F", unicode_emoji="🎖️"),
    POD_CHAMPION_ROLE,
    ManagedRole(ORGANIZER_ROLE_NAME, "#F38300"),
    ManagedRole(TOP_P0P1_CHALLENGER_ROLE_NAME, P0P1_COLOR),
    ManagedRole(FANTASY_CHAMPION_ROLE_NAME, P0P1_COLOR),
    ManagedRole(REMINDER_ROLE_NAME, REMINDER_COLOR, aliases=("P0P1 Reminder",)),
    ManagedRole(DAILY_SEALED_ROLE_NAME, DAILY_SEALED_COLOR),
) + tuple(ManagedRole(spec.name, unicode_emoji=spec.icon) for spec in AWARD_ROLES)


def pod_champion_glyph() -> str:
    """The uploaded fleur-de-lis, falling back to the unicode one until the application emojis load"""
    return emojis.get(POD_CHAMPION_EMOJI) or "⚜️"


def pod_champion_mention(guild: discord.Guild | None) -> str:
    """The real role tag, which renders the tan pill wherever mentions are suppressed or the surface is
    an embed. A missing role falls back to the synthetic label."""
    role = find_role(guild, POD_CHAMPION_ROLE_NAME)
    return role.mention if role is not None else SYNTHETIC_POD_CHAMPION_TAG


def organizer_mention(guild: discord.Guild | None) -> str:
    return role_mention(guild, ORGANIZER_ROLE_NAME)


def spec_named(name: str) -> PingRole | None:
    for spec in PING_ROLES:
        if spec.name == name:
            return spec
    return None


def button_custom_id(spec: PingRole) -> str:
    return f"role-toggle-{spec.name.lower().replace(' ', '-')}"


def blurb_with_time(spec: PingRole) -> str:
    """A slot_key role pairs its blurb with every hour its slot_key starts at across a week. Roles with no slot_key
    show their blurb alone."""
    if spec.slot_key is None:
        return spec.blurb
    stamps = _slot_stamps(spec.slot_key)
    if not stamps:
        return spec.blurb
    times = ", ".join(f"<t:{int(stamp.timestamp())}:t>" for stamp in stamps)
    return f"{spec.blurb} at {times}" if spec.blurb else f"at {times}"


def _slot_stamps(slot_key: str, *, today: date | None = None) -> list[datetime]:
    """One stamp per distinct start the slot_key runs at over the coming week, earliest hour first: a slot_key
    holding one hour every day names it once, and one that shifts on Saturday names both hours."""
    today = today or datetime.now(SCHEDULE_TZ).date()
    by_start: dict[time, datetime] = {}
    for offset in range(7):
        day = today + timedelta(days=offset)
        bucket = bucket_for_slot(day, slot_key)
        if bucket is None or bucket.start in by_start:
            continue
        by_start[bucket.start] = slot_event_time(day, bucket.key)
    return [by_start[start] for start in sorted(by_start)]


def display_emoji(spec: PingRole) -> str | None:
    """The Latest Set role wears the active set's symbol, so it rotates with the board; Mock Draft wears
    the preview set's, which is what mock drafts are for."""
    if spec.name == fi.LATEST_SET_ROLE_NAME:
        return str(fi.latest_emoji())
    if spec.name == MOCK_DRAFT_ROLE_NAME:
        symbol = emojis.set_symbol(preview_set_code())
        return str(symbol) if symbol is not None else emojis.resolve(spec.emoji)
    return emojis.resolve(spec.emoji)


def slot_grant_ping(spec: PingRole) -> str:
    return f"for drafts {spec.grant_when}"


def pod_role_grant_text(
    role_mention: str, ping: str, *, emoji: str = "", member_mention: str | None = None,
) -> str:
    """One role-grant line for every surface: `member_mention` set addresses a member by mention for a
    public thread post, unset addresses the clicker for an ephemeral reply."""
    if member_mention:
        subject = f"{emoji} {member_mention} you're".strip()
    else:
        subject = f"{emoji} You're".strip()
    return MSG_POD_ROLE_GRANTED.format(subject=subject, role=role_mention, ping=ping)


def build_grant_embed(
    user_mention: str, role: discord.Role, spec: PingRole, *, ping: str | None = None,
) -> discord.Embed:
    """The public embed announcing a fresh auto-grant in an event thread, used by the sesh listener.

    A role mention inside an embed never pings (only message content does), so the role tag is safe;
    it renders as the colored role pill from the viewer's role cache.
    """
    message = pod_role_grant_text(
        role.mention, ping or slot_grant_ping(spec),
        emoji=display_emoji(spec) or "", member_mention=user_mention,
    )
    return discord.Embed(
        description=message,
        color=role.color if role.color.value else discord.Color.blurple(),
    )


@dataclass(frozen=True)
class WelcomeMessage:
    content: str | None
    view: discord.ui.View
    embed: discord.Embed | None = None


def build_welcome_view(
    guild: discord.Guild, user_mention: str, *, show_link_17lands: bool = False,
) -> WelcomeMessage:
    """First-pod welcome as a classic message: the greeting heading in content so the mention pings and
    the (edited) marker stays inline when a newer welcome demotes this to a single line, with the body in
    a green embed box over the button row. Public, so it welcomes and points at the buttons and nothing
    else: which slot role the click granted rides on the clicker's ephemeral confirmation."""
    umbrella = discord.utils.get(guild.roles, name=POD_DRAFTERS_ROLE_NAME)
    pod_drafters = umbrella.mention if umbrella is not None else POD_DRAFTERS_ROLE_NAME
    content = MSG_POD_WELCOME_LEAD.format(user=user_mention, pod_drafters=pod_drafters)
    embed = discord.Embed(description=MSG_POD_WELCOME_BODY, color=discord.Color.green())
    return WelcomeMessage(content, _welcome_button_row(show_link_17lands=show_link_17lands), embed=embed)


def build_demoted_welcome_view(greeting: str) -> discord.ui.LayoutView:
    """A welcome once a newer one supersedes it: the greeting as plain text, no card and no buttons"""
    view = discord.ui.LayoutView(timeout=None)
    view.add_item(discord.ui.TextDisplay(greeting))
    return view


def build_grant_view(
    role: discord.Role, spec: PingRole, *, ping: str | None = None, arena_name: str | None = None,
    card_lead: str | None = None, show_link_17lands: bool = False,
) -> discord.ui.LayoutView:
    """The ephemeral card a returning drafter gets on a fresh slot grant: the grant line plus the same
    Pod Guide and Notifications buttons as the welcome. No self-mention — the card is ephemeral, so the
    reader is the subject. When linked, it shows their Arena handle and drops the Link Arena button; when
    unlinked it offers Link Arena so they can link before joining the lobby. `card_lead` folds the caller's
    join confirmation into the card, so a grant and an RSVP acknowledgement arrive as one message. Accented
    with the granted role's color."""
    grant_line = pod_role_grant_text(
        role.mention, ping or slot_grant_ping(spec), emoji=display_emoji(spec) or "",
    )
    if card_lead:
        grant_line = f"{card_lead}\n{grant_line}"
    text = _card_body(grant_line, arena_name=arena_name)
    accent = role.color if role.color.value else discord.Color.blurple()
    return _PodButtonCard(
        text, accent=accent, show_link_button=arena_name is None,
        show_link_17lands_button=show_link_17lands,
    )


def _card_body(lead: str, *, arena_name: str | None) -> str:
    """The card text below its lead, shared by the grant card and the RSVP confirmation card: the unlinked
    reader gets the link prompt, the linked reader gets nothing further. A linked handle answers a question
    nobody asked, and the format preference is worse than that — it decides nothing about a signup, so
    repeating it on a join reads as a promise."""
    if arena_name is None:
        return f"{lead}\n{MSG_ARENA_LINK_CTA}"
    return lead


def persistent_pod_card_view() -> discord.ui.LayoutView:
    """A component-only instance for `bot.add_view` so the welcome and grant-card buttons keep
    dispatching after a restart; the placeholder text is never shown — registration routes on the
    button custom_ids, which both cards share."""
    return _PodButtonCard("welcome", show_format_button=True, show_link_17lands_button=True)


class _PodButtonCard(discord.ui.LayoutView):
    """Shared Components V2 card behind the welcome, grant and replay-link notices"""

    def __init__(
        self, text: str, *, accent: discord.Color | None = None, show_link_button: bool = True,
        show_format_button: bool = False, show_link_17lands_button: bool = False,
        show_guide_button: bool = True, show_roles_button: bool = True, note: str | None = None,
    ) -> None:
        super().__init__(timeout=None)
        container = discord.ui.Container(accent_colour=accent or discord.Color.green())
        container.add_item(discord.ui.TextDisplay(text))
        if note is not None:
            container.add_item(discord.ui.Separator())
            container.add_item(discord.ui.TextDisplay(note))
        row = discord.ui.ActionRow()
        if show_link_button:
            row.add_item(_LinkArenaButton())
        if show_link_17lands_button:
            row.add_item(_Link17LandsButton())
        if show_guide_button:
            row.add_item(_PodGuideButton())
        if show_roles_button:
            row.add_item(ManageRolesButton())
        if show_format_button:
            row.add_item(_FormatPreferenceButton())
        self.add_item(container)
        self.add_item(row)


LINK_ARENA_BUTTON_ID = "pod_welcome_link_arena"
LINK_17LANDS_BUTTON_ID = "pod_welcome_link_17lands"
POD_GUIDE_BUTTON_ID = "pod_welcome_guide"
MANAGE_ROLES_BUTTON_ID = "pod_welcome_roles"
FORMAT_PREFERENCE_BUTTON_ID = "pod_welcome_format"
MSG_PICKER_UNAVAILABLE = "The preference picker is not available right now"
MSG_17LANDS_ALREADY_LINKED = "Your 17lands profile is already linked"
_ARENA_HANDLE_RE = re.compile(r"^.+#\d+$")

FormatPreferenceOpener = Callable[[discord.Interaction], Awaitable[None]]

_format_preference_opener: FormatPreferenceOpener | None = None


def register_format_preference_opener(handler: FormatPreferenceOpener) -> None:
    """Wire the preference-picker launch. The daily-poll task registers it at import so this module
    stays free of a task import and the button works on any card."""
    global _format_preference_opener
    _format_preference_opener = handler


class _FormatPreferenceButton(discord.ui.Button):
    def __init__(self) -> None:
        super().__init__(
            label=MSG_FORMAT_PREFERENCE_BUTTON, style=discord.ButtonStyle.primary,
            emoji=fi.FLEXIBLE_EMOJI, custom_id=FORMAT_PREFERENCE_BUTTON_ID,
        )

    async def callback(self, interaction: discord.Interaction) -> None:
        if _format_preference_opener is None:
            await interaction.response.send_message(MSG_PICKER_UNAVAILABLE, ephemeral=True)
            return
        await _format_preference_opener(interaction)


class _LinkArenaButton(discord.ui.Button):
    def __init__(self) -> None:
        super().__init__(
            label="Link Arena",
            style=discord.ButtonStyle.primary,
            emoji=emojis.get("mtga"),
            custom_id=LINK_ARENA_BUTTON_ID,
        )

    async def callback(self, interaction: discord.Interaction) -> None:
        existing = await _linked_arena_handle(str(interaction.user.id))
        await interaction.response.send_modal(_LinkArenaModal(existing=existing))


class _Link17LandsButton(discord.ui.Button):
    def __init__(self) -> None:
        super().__init__(
            label="Link 17Lands",
            style=discord.ButtonStyle.primary,
            emoji=emojis.get_emoji("17lands"),
            custom_id=LINK_17LANDS_BUTTON_ID,
        )

    async def callback(self, interaction: discord.Interaction) -> None:
        user_id = str(interaction.user.id)
        audit.event("rsvp_link_17lands_clicked", user_id=user_id)
        if await asyncio.to_thread(_has_seventeenlands_token, user_id):
            await interaction.response.send_message(
                MSG_17LANDS_ALREADY_LINKED, view=_Relink17LandsView(), ephemeral=True,
            )
            return
        await start_link_17lands_flow(interaction.client, interaction)


class _Relink17LandsView(discord.ui.View):
    @discord.ui.button(label="Link Again", style=discord.ButtonStyle.primary)
    async def relink(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        audit.event("rsvp_relink_17lands_clicked", user_id=str(interaction.user.id))
        await start_link_17lands_flow(interaction.client, interaction)


class _PodGuideButton(discord.ui.Button):
    def __init__(self, style: discord.ButtonStyle = discord.ButtonStyle.success, row: int | None = None) -> None:
        super().__init__(
            label="Pod Guide", style=style, emoji="📖", custom_id=POD_GUIDE_BUTTON_ID, row=row,
        )

    async def callback(self, interaction: discord.Interaction) -> None:
        guide = render_pod_guide_embed_body(interaction.guild)
        await interaction.response.send_message(
            embed=discord.Embed(description=guide, color=discord.Color.green()),
            ephemeral=True,
            allowed_mentions=discord.AllowedMentions.none(),
        )


class ManageRolesButton(discord.ui.Button):
    def __init__(self, row: int | None = None) -> None:
        super().__init__(
            label="Notifications", style=discord.ButtonStyle.primary, emoji="🔔", custom_id=MANAGE_ROLES_BUTTON_ID,
            row=row,
        )

    async def callback(self, interaction: discord.Interaction) -> None:
        from bot.commands.roles import RolesView

        held = {role.name for role in getattr(interaction.user, "roles", [])}
        dm_opt_in = await asyncio.to_thread(_dm_opt_in_for, str(interaction.user.id))
        await interaction.response.send_message(
            view=RolesView(held, interaction.guild, in_guild=interaction.guild is not None, dm_opt_in=dm_opt_in),
            ephemeral=True,
            allowed_mentions=discord.AllowedMentions.none(),
        )


def _welcome_button_row(*, show_link_17lands: bool) -> discord.ui.View:
    view = discord.ui.View(timeout=None)
    view.add_item(_LinkArenaButton())
    if show_link_17lands:
        view.add_item(_Link17LandsButton())
    view.add_item(_PodGuideButton())
    view.add_item(ManageRolesButton())
    return view


def _dm_opt_in_for(discord_id: str) -> bool:
    with SessionLocal() as session:
        return dm_draft_link_enabled(session, discord_id)


def _has_seventeenlands_token(discord_id: str) -> bool:
    with SessionLocal() as session:
        token = session.execute(
            select(Player.seventeenlands_token).where(Player.discord_id == discord_id)
        ).scalar_one_or_none()
    return bool(token)


async def submit_arena_link(interaction: discord.Interaction, arena_name: str) -> str | None:
    """Validate and store an Arena handle from a modal, replying only on a bad format. Returns the linked
    handle on success without a response, so the caller owns the success reply — the in-channel
    announcement, or a DM's in-place re-render. Shared so validation can't drift."""
    if not _ARENA_HANDLE_RE.match(arena_name):
        await interaction.response.send_message(MSG_ARENA_BAD_FORMAT, ephemeral=True)
        return None
    with SessionLocal() as session:
        player_id = attach_arena_alias(
            session,
            discord_id=str(interaction.user.id),
            discord_username=interaction.user.name,
            display_name=interaction.user.display_name,
            avatar_hash=extract_avatar_hash(interaction.user),
            arena_name=arena_name,
            overwrite=True,
        )
        session.commit()
    log.info(f"pod-welcome-link: {interaction.user} linked {arena_name} (player_id={player_id})")
    return arena_name


class _LinkArenaModal(discord.ui.Modal, title="Link Arena Handle"):
    handle = discord.ui.TextInput(
        label="MTG Arena Handle",
        placeholder="ArenaID#12345",
        min_length=3,
        max_length=40,
        required=True,
    )

    def __init__(self, after_link=None, existing: str | None = None) -> None:
        super().__init__()
        self.after_link = after_link
        if existing:
            self.remove_item(self.handle)
            note = MSG_ARENA_ALREADY_LINKED_NOTE.format(emoji=emojis.get("mtga"), arena_name=existing)
            self.add_item(discord.ui.TextDisplay(note))
            self.add_item(self.handle)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        arena_name = await submit_arena_link(interaction, str(self.handle.value).strip())
        if arena_name is None:
            return
        if self.after_link is not None:
            await self.after_link(interaction, arena_name)
            return
        linked = MSG_ARENA_LINKED.format(
            emoji=emojis.get("mtga"), mention=interaction.user.mention, arena_name=arena_name,
        )
        no_pings = discord.AllowedMentions(users=False, everyone=False, roles=False)
        if is_pod_coordination_channel(interaction.channel):
            await interaction.response.send_message(linked, ephemeral=True, allowed_mentions=no_pings)
        else:
            await interaction.response.defer()
            await interaction.channel.send(linked, allowed_mentions=no_pings)
        await _handoff_active_lobby_link(interaction)


def format_join_line(session_id: str, name: str, *, arena: bool = True) -> str:
    """The one-line join call to action shared by the lobby DM, the in-thread Join Draft reply, and the
    post-link handoff: the personalized Draftmancer link plus the identity, mtga emoji first when the app
    emoji resolves. `arena` is False for a mock draft, where the name is a Discord one."""
    emoji = emojis.get("mtga") if arena else ""
    identity = f"{emoji} **{name}**" if emoji else f"**{name}**"
    return MSG_JOIN_LINE.format(url=draftmancer_url_for(session_id, name), identity=identity)


async def _handoff_active_lobby_link(interaction: discord.Interaction) -> None:
    """Right after a link, hand back the personalized session link for a live lobby the player is in, so
    linking from the Join Draft nudge (or anywhere during a lobby) needs no second Join Draft click."""
    lobby = active_lobby_link_for(str(interaction.user.id))
    if lobby is None:
        return
    session_id, arena_name = lobby
    await interaction.followup.send(format_join_line(session_id, arena_name), ephemeral=True)


def build_link_arena_button() -> discord.ui.Button:
    """The registered Link Arena button, for embedding in the Join Draft nudge and the unlinked lobby
    DM. Shares the registered custom_id so clicks dispatch after a restart."""
    return _LinkArenaButton()


def build_link_arena_view() -> discord.ui.View:
    view = discord.ui.View(timeout=None)
    view.add_item(build_link_arena_button())
    return view


def build_link_arena_modal(after_link=None) -> discord.ui.Modal:
    """The Link Arena modal with an optional `after_link(interaction, arena_name)` step run on a
    successful link in place of the default in-channel announcement — the lobby DM uses it to re-render
    itself with the personalized link."""
    return _LinkArenaModal(after_link=after_link)


def build_pod_guide_button(row: int | None = None) -> discord.ui.Button:
    url = f"{settings.public_site_url.rstrip('/')}/pods/guide"
    return discord.ui.Button(label="Guide", style=discord.ButtonStyle.link, emoji="📖", url=url, row=row)


async def _linked_arena_handle(discord_id: str) -> str | None:
    return await asyncio.to_thread(_arena_handle_sync, discord_id)


def _arena_handle_sync(discord_id: str) -> str | None:
    with SessionLocal() as session:
        return player_arena_handle(session, discord_id)


@dataclass(frozen=True)
class PodCardState:
    """Everything the pod card needs to know about its reader, off one row of one session: which link
    buttons to offer, and whether they have finished a pod before. Reading these apart puts extra round
    trips in front of a click's answer, which is the whole latency budget of a button press."""
    arena_name: str | None
    has_token: bool
    drafted_before: bool


async def pod_card_state(discord_id: str) -> PodCardState:
    return await asyncio.to_thread(_pod_card_state_sync, discord_id)


def _pod_card_state_sync(discord_id: str) -> PodCardState:
    with SessionLocal() as session:
        player = session.execute(
            select(Player).where(Player.discord_id == discord_id)
        ).scalar_one_or_none()
        if player is None:
            return PodCardState(None, False, False)
        return PodCardState(
            arena_name=player.arena_name if full_arena_handle(player.arena_name) else None,
            has_token=bool(player.seventeenlands_token),
            drafted_before=player.first_pod_at is not None,
        )


WELCOME_SCAN_LIMIT = 50
HEADING_PREFIX = re.compile(r"^#{1,3}\s+")

_welcomed_member_ids: set[int] = set()


def _first_welcome_for(member_id: int) -> bool:
    """True the first time a member would be welcomed, False after — so re-gaining Pod Drafters (a
    Customize re-toggle, or a drop-and-return) never re-posts the public welcome. In-memory, so it
    re-arms on restart; a member only picks the role once in normal use, so the reset is harmless."""
    if member_id in _welcomed_member_ids:
        return False
    _welcomed_member_ids.add(member_id)
    return True


def forget_welcome(member_id: int) -> None:
    """Drop a member's welcomed mark so `!test reset` can replay the first-pod welcome for the tester."""
    _welcomed_member_ids.discard(member_id)


async def send_welcome(
    client: discord.Client, member: discord.abc.User, welcome: WelcomeMessage,
) -> discord.Message | None:
    """Post the welcome in pod-draft-chat, pinging the newcomer; None when it can't be sent"""
    channel = resolve_pod_chat_channel(client)
    if channel is None:
        return None
    mentions = discord.AllowedMentions(users=[member], roles=False, everyone=False)
    return await post_welcome_card(channel, welcome, mentions=mentions)


async def post_welcome(interaction: discord.Interaction, welcome: WelcomeMessage) -> None:
    """The interaction-path welcome, ephemeral when pod-draft-chat can't be resolved"""
    if await send_welcome(interaction.client, interaction.user, welcome) is None:
        await interaction.followup.send(
            content=welcome.content, embed=welcome.embed, view=welcome.view, ephemeral=True,
        )


async def post_welcome_card(
    channel: discord.abc.Messageable, welcome: WelcomeMessage, *, mentions: discord.AllowedMentions,
) -> discord.Message | None:
    """Post a welcome and demote the ones already standing; None when the send fails"""
    try:
        posted = await channel.send(
            content=welcome.content, embed=welcome.embed, view=welcome.view, allowed_mentions=mentions,
        )
    except discord.HTTPException:
        log.warning("could not post the pod welcome", exc_info=True)
        return None
    await demote_older_welcomes(channel, newest=posted.id)
    return posted


async def demote_older_welcomes(channel: discord.abc.Messageable, *, newest: int) -> int:
    """Strip the buttons off every welcome older than `newest`, returning how many were demoted. A classic
    welcome loses its buttons in place; a Components V2 welcome left from before that switch keeps its
    container, since Discord will not edit a V2 message into a classic one."""
    guild = getattr(channel, "guild", None)
    bot_id = guild.me.id if guild is not None else None
    demoted = 0
    async for message in channel.history(limit=WELCOME_SCAN_LIMIT):
        if message.id >= newest or (bot_id is not None and message.author.id != bot_id):
            continue
        greeting = welcome_card_greeting(message)
        if greeting is None:
            continue
        try:
            if message.flags.components_v2:
                await message.edit(
                    view=build_demoted_welcome_view(greeting),
                    allowed_mentions=discord.AllowedMentions.none(),
                )
            else:
                await message.edit(
                    content=greeting, embed=None, view=None,
                    allowed_mentions=discord.AllowedMentions.none(),
                )
            demoted += 1
        except discord.HTTPException:
            log.warning(f"could not demote welcome {message.id}", exc_info=True)
    return demoted


def welcome_card_greeting(message: discord.Message) -> str | None:
    """The greeting off a welcome that still carries its buttons, as a plain line naming the drafter"""
    components = list(_flat_components(message))
    carries_buttons = any(
        isinstance(item, Button) and item.custom_id == MANAGE_ROLES_BUTTON_ID for item in components
    )
    if not carries_buttons:
        return None
    if message.content.strip():
        return _demoted_greeting(message.content, message.mentions)
    for item in components:
        if isinstance(item, TextDisplay) and item.content.strip():
            return _demoted_greeting(item.content, message.mentions)
    return None


def _demoted_greeting(content: str, mentioned: list[discord.User | discord.Member]) -> str:
    greeting = HEADING_PREFIX.sub("", content.splitlines()[0])
    for user in mentioned:
        bold_name = f"**{discord.utils.escape_markdown(user.display_name)}**"
        greeting = re.sub(rf"<@!?{user.id}>", bold_name, greeting)
    return greeting


def _flat_components(message: discord.Message) -> Iterable[discord.Component]:
    for component in message.components:
        yield component
        yield from getattr(component, "children", ())


async def announce_pod_grant(interaction: discord.Interaction, *, first_pod: bool) -> None:
    """The one notice a signup still earns: the public welcome in pod-draft-chat for a first-ever drafter
    with no linked Arena handle. Anyone already linked reached `/link-arena` on their own and needs no
    introduction, and picking up a slot role says nothing worth a message — the confirmation the caller
    already sent carries the Notifications button for changing it."""
    user = interaction.user
    arena_name = await _linked_arena_handle(str(user.id))
    if not (first_pod and arena_name is None and _first_welcome_for(user.id)):
        log.info(f"no pod welcome for {user}: first_pod={first_pod} linked={arena_name is not None}")
        return
    has_token = await asyncio.to_thread(_has_seventeenlands_token, str(user.id))
    welcome = build_welcome_view(interaction.guild, user.mention, show_link_17lands=not has_token)
    await post_welcome(interaction, welcome)
    log.info(f"posted first-pod welcome for {user}")


async def send_join_confirmation_card(
    interaction: discord.Interaction, *, lead: str, accent: discord.Color, state: PodCardState,
    note: str | None = None,
) -> None:
    """A join acknowledgement (RSVP Yes/Maybe, launcher slot add, picker Confirm) as a full pod card:
    the confirmation lead over the Link Arena / Pod Guide / Notifications row, so every join click offers
    the self-service controls, not only the click that granted a role.

    The Pod Guide goes to first-time drafters only. It is a long read, and someone who has already played
    a pod knows how one runs, so on their card it is a button in the way of the confirmation.

    `state` is passed in rather than read here: the caller starts that read alongside its own roster write,
    so the card costs no round trip of its own."""
    card = _PodButtonCard(
        _card_body(lead, arena_name=state.arena_name),
        accent=accent, show_link_button=state.arena_name is None,
        show_link_17lands_button=not state.has_token,
        show_guide_button=not state.drafted_before, note=note,
    )
    await interaction.followup.send(view=card, ephemeral=True, allowed_mentions=discord.AllowedMentions.none())


async def announce_onboarding_welcome(client: discord.Client, member: discord.Member) -> None:
    """Public pod-draft-chat welcome for a Pod Drafters gain from onboarding or an invite, skipped once linked"""
    if await _linked_arena_handle(str(member.id)) is not None:
        log.info(f"onboarding welcome skipped for {member}: already linked")
        return
    if not _first_welcome_for(member.id):
        log.info(f"onboarding welcome skipped for {member}: already welcomed")
        return
    has_token = await asyncio.to_thread(_has_seventeenlands_token, str(member.id))
    welcome = build_welcome_view(member.guild, member.mention, show_link_17lands=not has_token)
    posted = await send_welcome(client, member, welcome)
    log.info(f"onboarding welcome {'posted' if posted else 'failed to post'} for {member}")


async def post_replay_link_prompt(thread: discord.abc.Messageable | None, event_id: str) -> None:
    discord_ids = await asyncio.to_thread(unlinked_first_finishers_sync, event_id)
    if thread is None or not discord_ids:
        return
    await send_replay_link_card(thread)
    log.info(f"replay link prompt posted for {len(discord_ids)} unlinked player(s) in event {event_id}")


async def send_replay_link_card(channel: discord.abc.Messageable) -> None:
    view = discord.ui.View(timeout=None)
    view.add_item(_Link17LandsButton())
    await channel.send(embed=discord.Embed(description=MSG_REPLAY_LINK_PROMPT, color=discord.Color.green()), view=view)


async def send_mock_welcome_card(
    interaction: discord.Interaction, *, join_line: str, holds_mock_ping: bool,
) -> None:
    """The first-pod notice for a drafter whose first pod is a mock, folded into their Join Draft reply.
    Ephemeral where a scheduled pod's welcome is public: a mock is a practice lobby anyone can open at any
    hour, so welcoming each joiner in pod-draft-chat would be noise in a channel they were never sent to.
    Carries only the Notifications button: a mock seats players by their Discord name and pairs no matches,
    so neither an Arena handle nor the Pod Guide has anything to do with the click."""
    role_mentions = [role_mention(interaction.guild, POD_DRAFTERS_ROLE_NAME)]
    emoji = emojis.get("llu")
    mock_spec = spec_named(MOCK_DRAFT_ROLE_NAME) if holds_mock_ping else None
    if mock_spec is not None:
        role_mentions.insert(0, role_mention(interaction.guild, MOCK_DRAFT_ROLE_NAME))
        emoji = display_emoji(mock_spec) or emoji
    text = MSG_MOCK_WELCOME.format(join_line=join_line, emoji=emoji, roles=" and ".join(role_mentions))
    card = _PodButtonCard(text, show_link_button=False, show_guide_button=False)
    await interaction.followup.send(view=card, ephemeral=True, allowed_mentions=discord.AllowedMentions.none())


async def grant_pod_roles(member: discord.Member, role_name: str | None) -> bool:
    """Give a signup the roles it earns and say whether this was their first pod, which is all a caller
    acts on now: both grants are silent.

    Pod Drafters is unconditional — it carries the name color and the server-wide announcements, and
    every pod player holds it. The slot role is skipped when the player switched it off in `/roles`,
    which is stored against `PingRole.key` and never expires: an auto-grant that re-added it would
    undo the one place they said no."""
    first_pod = await grant_pod_drafters(member)
    spec = spec_named(role_name) if role_name else None
    if spec is None:
        return first_pod
    declined = await asyncio.to_thread(declined_pod_roles_sync, str(member.id))
    if spec.key in declined:
        log.info(f"{member} declined {spec.name}; leaving it off")
        return first_pod
    role = find_role(member.guild, spec.name)
    if role is not None:
        await grant_role(member, role)
    return first_pod


async def grant_mock_draft_role(member: discord.Member) -> tuple[bool, bool]:
    """Give a mock-draft joiner the Pod Drafters umbrella and the mock ping. Returns whether this was
    their first pod, and whether they hold the mock ping afterwards, which the Join Draft click turns into
    a notice naming the roles it granted. Both grants are silent.

    Pod Drafters is unconditional, the same as on a scheduled pod: a mock is a pod draft, so its joiners
    belong on the server-wide announcements. The mock ping is skipped once they switched it off in
    `/roles` — that choice never expires."""
    first_pod = await grant_pod_drafters(member)
    spec = spec_named(MOCK_DRAFT_ROLE_NAME)
    role = find_role(member.guild, MOCK_DRAFT_ROLE_NAME)
    if spec is None or role is None:
        return first_pod, False
    if role in member.roles:
        return first_pod, True
    declined = await asyncio.to_thread(declined_pod_roles_sync, str(member.id))
    if spec.key in declined:
        log.info(f"{member} declined {spec.name}; leaving it off")
        return first_pod, False
    granted = await grant_role(member, role)
    if granted:
        log.info(f"granted {spec.name!r} to {member}")
    return first_pod, granted


def auto_grant_spec_for_event(event_time) -> PingRole | None:
    """The ping role auto-granted to RSVPs of the pod at this time, or None. Resolves off the poll
    buckets (weekend + time-of-day), so a launcher pod and a weekly-schedule pod at the same slot map
    to the same role regardless of weekday."""
    role_name = slot_role_name_for_event_time(event_time)
    if role_name is None:
        return None
    spec = spec_named(role_name)
    return spec if spec is not None and spec.auto_grant else None


def plan_set_champion_swap(
    holder_ids: Iterable[str], champion_ids: Iterable[str],
) -> tuple[set[str], set[str]]:
    """(outgoing, incoming) for the crown: holders who did not win again step down, winners who do not
    already wear it step up. A back-to-back champion appears in neither, so their role is left alone."""
    holders, champions = set(holder_ids), set(champion_ids)
    return holders - champions, champions - holders


def champion_role_mention(role: discord.Role | None) -> str:
    """The real role tag, which renders the sky-blue pill. Safe wherever mentions are suppressed or the
    surface is an embed, which never pings. A missing role falls back to the synthetic label."""
    return role.mention if role is not None else SYNTHETIC_CHAMPION_TAG


async def swap_set_champion_role(guild: discord.Guild | None, champion_ids: Iterable[str]) -> None:
    """Hand the crown to the new Set Champion once the championship post is up, and move the outgoing
    holder to Prior Set Champion. Prior holds exactly this ceremony's dethroned champion: whoever held it
    before is dropped, so it never accumulates and always names the single previous set's champion. A
    repeat winner keeps the crown and produces no Prior holder."""
    champions = {str(user_id) for user_id in champion_ids}
    if guild is None or not champions:
        return
    champion_role = find_role(guild, SET_CHAMPION_ROLE_NAME)
    if champion_role is None:
        log.warning(f"no {SET_CHAMPION_ROLE_NAME!r} role in {guild.name}, crown not handed over")
        return
    holders = {str(member.id): member for member in champion_role.members}
    outgoing, incoming = plan_set_champion_swap(holders, champions)
    for user_id in outgoing:
        await _drop_award_role(holders[user_id], champion_role, "set championship ended")
    for user_id in incoming:
        member = guild.get_member(int(user_id))
        if member is None:
            log.info(f"champion {user_id} is not a member of {guild.name}, crown not granted")
            continue
        await _grant_award_role(member, champion_role, "set championship won")
    prior_role = find_role(guild, PRIOR_SET_CHAMPION_ROLE_NAME)
    if prior_role is not None and outgoing:
        await _hand_over_role(
            guild, prior_role, sorted(outgoing),
            grant_reason="set championship ended", drop_reason="no longer the previous set champion",
        )


def set_champion_title_name(set_code: str) -> str:
    """The permanent per-set champion role, named the way the set is said out loud."""
    return f"{set_short_name_for(set_code)} {SET_CHAMPION_ROLE_NAME}"


def set_symbol_icon(set_code: str) -> bytes | None:
    """The set's symbol PNG for a role icon, or None when the repo carries no symbol for that code —
    a set added before its artwork lands still gets its role, just without the glyph."""
    path = SET_SYMBOLS_DIR / f"{set_code.lower()}.png"
    return path.read_bytes() if path.is_file() else None


async def grant_set_champion_title(
    guild: discord.Guild | None, set_code: str | None, champion_ids: Iterable[str],
) -> None:
    """Give this set's champion the permanent title role, creating it the first time a set is won.

    Handed over the moment the championship finalizes, not when the crown later moves on, so a title never
    depends on a future ceremony running: a set whose championship never happens costs nobody theirs, and a
    re-finalize grants nothing twice. Unlike the crown this is never taken away, so these accumulate — white,
    mentionable and hoisted, wearing the set symbol, and Discord creates each at the bottom of the list where
    they belong.
    """
    champions = {str(user_id) for user_id in champion_ids}
    if guild is None or set_code is None or not champions:
        return
    role = await ensure_set_champion_title(guild, set_code)
    if role is None:
        return
    for user_id in champions:
        member = guild.get_member(int(user_id))
        if member is None:
            log.info(f"champion {user_id} is not a member of {guild.name}, {role.name!r} not granted")
            continue
        if role in member.roles:
            continue
        try:
            await member.add_roles(role, reason="set championship won")
            log.info(f"granted {role.name!r} to {member}")
        except discord.HTTPException:
            log.warning(f"could not grant {role.name!r} to {member}", exc_info=True)


async def ensure_set_champion_title(guild: discord.Guild | None, set_code: str | None) -> discord.Role | None:
    """The set's title role, created when missing and holding nobody until the championship finalizes.

    Called when the championship pod is scheduled, so the role is on the server for the whole event rather
    than appearing the moment it is won, and again at finalize so a hand-made championship still gets one.
    An existing role is repaired rather than replaced, so one a mod made by hand picks up the mention flag,
    the hoist and the symbol without losing its holders.
    """
    if guild is None or set_code is None:
        return None
    name = set_champion_title_name(set_code)
    icon = set_symbol_icon(set_code) if "ROLE_ICONS" in guild.features else None
    role = find_role(guild, name)
    if role is None:
        fields: dict = {
            "name": name,
            "colour": discord.Colour.from_str(SET_CHAMPION_TITLE_COLOR),
            "mentionable": True,
            "hoist": True,
        }
        if icon is not None:
            fields["display_icon"] = icon
        try:
            created = await guild.create_role(reason="set championship title", **fields)
            log.info(f"created {name!r} in {guild.name}")
        except discord.HTTPException:
            log.warning(f"could not create {name!r} in {guild.name}", exc_info=True)
            return None
        await _file_above_earlier_titles(created)
        return created
    drift: dict = {}
    if not role.mentionable:
        drift["mentionable"] = True
    if not role.hoist:
        drift["hoist"] = True
    if icon is not None and role.icon is None and role.unicode_emoji is None:
        drift["display_icon"] = icon
    if drift:
        try:
            await role.edit(reason="set championship title sync", **drift)
            log.info(f"synced {name!r} in {guild.name}: {', '.join(drift)}")
        except discord.HTTPException:
            log.warning(f"could not sync {name!r} in {guild.name}", exc_info=True)
    return role


def is_set_champion_title(name: str) -> bool:
    """A per-set title role rather than one of the two rotating champion roles. Matched on the name, which
    is what also claims the roles a mod named by hand before the bot created any."""
    return name.endswith(SET_CHAMPION_ROLE_NAME) and name not in (
        SET_CHAMPION_ROLE_NAME, PRIOR_SET_CHAMPION_ROLE_NAME,
    )


async def _file_above_earlier_titles(role: discord.Role) -> None:
    """Sit the newest set's title directly above every earlier one, so the block reads newest first. Only
    the roles above the insert point shift, and they keep their order among themselves. A guild with no
    earlier title leaves the role where Discord created it, at the bottom."""
    earlier = [
        other for other in role.guild.roles
        if other.id != role.id and is_set_champion_title(other.name)
    ]
    if not earlier:
        return
    target = max(other.position for other in earlier) + 1
    if role.position == target:
        return
    try:
        await role.edit(position=target, reason="set championship title order")
        log.info(f"filed {role.name!r} at position {target} in {role.guild.name}")
    except discord.HTTPException:
        log.warning(f"could not reorder {role.name!r} in {role.guild.name}", exc_info=True)


async def apply_award_roles(guild: discord.Guild | None, awarded: dict[str, Sequence[str]]) -> None:
    """Hand each Set Awards role to everyone the ceremony named for it — the winner and the runner-ups
    printed beside them — and take it from whoever held it before.

    The roles carry an icon and no color, so a recipient shows the award glyph and keeps whatever name color
    they already had. Missing roles are created here rather than waited on, so a ceremony never has to land
    after a reconcile to hand anything over. A category nobody was named for is left untouched: the ceremony
    is re-runnable mid-set, and a category that has not been earned yet must not strip the previous holder.
    """
    if guild is None:
        return
    for spec in AWARD_ROLES:
        await _ensure_managed_role(guild, ManagedRole(spec.name, unicode_emoji=spec.icon))
        role = find_role(guild, spec.name)
        if role is None:
            log.warning(f"no {spec.name!r} role in {guild.name}, award not handed over")
            continue
        await _hand_over_role(
            guild, role, awarded.get(spec.key, ()),
            grant_reason="set award won", drop_reason="set award passed to a new winner",
        )


async def grant_pod_champion(guild: discord.Guild | None, champion_ids: Sequence[str]) -> None:
    """Move the pod crown to the new champion; an empty `champion_ids` leaves the current holder alone"""
    if guild is None:
        return
    await _ensure_managed_role(guild, POD_CHAMPION_ROLE)
    role = find_role(guild, POD_CHAMPION_ROLE_NAME)
    if role is None:
        log.warning(f"no {POD_CHAMPION_ROLE_NAME!r} role in {guild.name}, pod crown not handed over")
        return
    await _hand_over_role(
        guild, role, champion_ids,
        grant_reason="pod season won", drop_reason="pod season passed to a new champion",
    )


async def _hand_over_role(
    guild: discord.Guild, role: discord.Role, awarded_ids: Sequence[str], *,
    grant_reason: str, drop_reason: str,
) -> None:
    holders = {str(member.id): member for member in role.members}
    outgoing, incoming = plan_award_role_swap(holders, awarded_ids)
    for user_id in outgoing:
        await _drop_award_role(holders[user_id], role, drop_reason)
    for user_id in incoming:
        member = guild.get_member(int(user_id))
        if member is None:
            log.info(f"recipient {user_id} is not in {guild.name}, {role.name!r} not granted")
            continue
        await _grant_award_role(member, role, grant_reason)


def plan_award_role_swap(
    holders: dict[str, discord.Member], awarded_ids: Sequence[str],
) -> tuple[list[str], list[str]]:
    """Who loses the role and who gains it, for the whole set of people an award names. Anyone already
    holding it produces no edits, so re-running the ceremony is free. An empty ``awarded_ids`` means the
    award went unearned, which leaves every current holder alone."""
    awarded = set(awarded_ids)
    if not awarded:
        return [], []
    outgoing = sorted(user_id for user_id in holders if user_id not in awarded)
    incoming = list(dict.fromkeys(user_id for user_id in awarded_ids if user_id not in holders))
    return outgoing, incoming


async def _grant_award_role(member: discord.Member, role: discord.Role, reason: str) -> None:
    try:
        await member.add_roles(role, reason=reason)
        log.info(f"granted {role.name!r} to {member}")
    except discord.HTTPException:
        log.warning(f"could not grant {role.name!r} to {member}", exc_info=True)


async def _drop_award_role(member: discord.Member, role: discord.Role, reason: str) -> None:
    try:
        await member.remove_roles(role, reason=reason)
        log.info(f"removed {role.name!r} from {member}")
    except discord.HTTPException:
        log.warning(f"could not remove {role.name!r} from {member}", exc_info=True)


async def reconcile_ping_roles(bot: discord.Client) -> None:
    """Make every guild's roles match PING_ROLES — create, rename-via-alias, and recolor as needed."""
    for guild in bot.guilds:
        me = guild.me
        if me is None or not me.guild_permissions.manage_roles:
            log.info(f"ping-role reconcile skipped in {guild.name}: missing Manage Roles")
            continue
        for spec in PING_ROLES:
            await _ensure_role(guild, spec)
        await _keep_umbrella_on_top(guild)
        for managed in MANAGED_ROLES:
            await _ensure_managed_role(guild, managed)


async def strip_pod_roles(member: discord.Member) -> int:
    """Remove the auto-granted pod ping roles — the slot roles, Mock Drafters, and the Pod Drafters
    umbrella — from one member. Backs `!test reset` so the tester's own re-test starts with no leftover
    grants; the opt-in-only Pod Queue role is left alone. Returns the number of roles removed."""
    target_names = {POD_DRAFTERS_ROLE_NAME} | {spec.name for spec in PING_ROLES if spec.auto_grant}
    roles = [role for role in member.roles if role.name in target_names]
    if not roles:
        return 0
    try:
        await revoke_roles(member, roles, reason="test reset")
    except discord.HTTPException:
        log.warning(f"could not strip pod roles from {member.id} in {member.guild.name}", exc_info=True)
        return 0
    return len(roles)


async def _keep_umbrella_on_top(guild: discord.Guild) -> None:
    """Members wear the gray Pod Drafters umbrella for their name color; every other ping role must
    sit below it in the hierarchy so its color stays a cosmetic mention-pill color."""
    umbrella = discord.utils.get(guild.roles, name=POD_DRAFTERS_ROLE_NAME)
    if umbrella is None:
        return
    for spec in PING_ROLES:
        if spec.name == POD_DRAFTERS_ROLE_NAME:
            continue
        role = discord.utils.get(guild.roles, name=spec.name)
        if role is None or role.position < umbrella.position:
            continue
        try:
            await role.edit(position=umbrella.position, reason="ping-role reorder below umbrella")
            log.info(f"moved {spec.name!r} below {POD_DRAFTERS_ROLE_NAME!r} in {guild.name}")
        except discord.HTTPException:
            log.warning(f"could not reorder {spec.name!r} in {guild.name}", exc_info=True)


async def _ensure_role(guild: discord.Guild, spec: PingRole) -> None:
    role = discord.utils.get(guild.roles, name=spec.name) or await _adopt_alias(guild, spec)
    if role is None:
        await _create_role(guild, spec)
        return
    for alias in spec.aliases:
        if discord.utils.get(guild.roles, name=alias) is not None:
            log.warning(f"both {spec.name!r} and stale alias {alias!r} exist in {guild.name}; delete the alias role")
    if spec.color is not None:
        wanted = discord.Colour.from_str(spec.color)
        if role.colour != wanted:
            try:
                await role.edit(colour=wanted, reason="ping-role recolor")
                log.info(f"recolored {spec.name!r} in {guild.name}")
            except discord.HTTPException:
                log.warning(f"could not recolor {spec.name!r} in {guild.name}", exc_info=True)


async def _ensure_managed_role(guild: discord.Guild, spec: ManagedRole) -> None:
    role = discord.utils.get(guild.roles, name=spec.name) or await _adopt_managed_alias(guild, spec)
    if role is None:
        try:
            await guild.create_role(reason="managed-role create", **_managed_role_fields(guild, spec))
            log.info(f"created {spec.name!r} in {guild.name}")
        except discord.HTTPException:
            log.warning(f"could not create {spec.name!r} in {guild.name}", exc_info=True)
        return
    drift = _managed_role_drift(guild, role, spec)
    if not drift:
        return
    try:
        await role.edit(reason="managed-role sync", **drift)
        log.info(f"synced {spec.name!r} in {guild.name}: {', '.join(drift)}")
    except discord.HTTPException:
        log.warning(f"could not sync {spec.name!r} in {guild.name}", exc_info=True)


def _managed_role_fields(guild: discord.Guild, spec: ManagedRole) -> dict:
    """Keys are the create/edit kwargs, so the icon rides ``display_icon``, which takes a unicode emoji as
    a plain string. ``Role.unicode_emoji`` is the read side of the same field and is not writable."""
    fields: dict = {"name": spec.name}
    if spec.color is not None:
        fields["colour"] = discord.Colour.from_str(spec.color)
    icon = _wanted_role_icon(guild, spec)
    if icon is not None:
        fields["display_icon"] = icon
    return fields


def _managed_role_drift(guild: discord.Guild, role: discord.Role, spec: ManagedRole) -> dict:
    drift: dict = {}
    if spec.color is not None:
        wanted = discord.Colour.from_str(spec.color)
        if role.colour != wanted:
            drift["colour"] = wanted
    icon = _wanted_role_icon(guild, spec)
    if icon is not None and role.unicode_emoji != icon:
        drift["display_icon"] = icon
    return drift


def _wanted_role_icon(guild: discord.Guild, spec: ManagedRole) -> str | None:
    """None below the boost level that unlocks role icons: Discord rejects the whole write when a guild
    without ROLE_ICONS is sent an icon, which would take any color change down with it."""
    if spec.unicode_emoji is None or "ROLE_ICONS" not in guild.features:
        return None
    return spec.unicode_emoji


async def _adopt_managed_alias(guild: discord.Guild, spec: ManagedRole) -> discord.Role | None:
    """Rename a managed role in place when its name moves to `aliases`, so the members already holding it
    keep it. Without this a rename orphans the old role and silently starts an empty new one."""
    for alias in spec.aliases:
        existing = discord.utils.get(guild.roles, name=alias)
        if existing is None:
            continue
        try:
            await existing.edit(name=spec.name, reason="managed-role rename")
            log.info(f"renamed {alias!r} -> {spec.name!r} in {guild.name}")
        except discord.HTTPException:
            log.warning(f"could not rename {alias!r} in {guild.name}", exc_info=True)
        return existing
    return None


async def _adopt_alias(guild: discord.Guild, spec: PingRole) -> discord.Role | None:
    for alias in spec.aliases:
        existing = discord.utils.get(guild.roles, name=alias)
        if existing is None:
            continue
        try:
            await existing.edit(name=spec.name, reason="ping-role rename")
            log.info(f"renamed {alias!r} -> {spec.name!r} in {guild.name}")
        except discord.HTTPException:
            log.warning(f"could not rename {alias!r} in {guild.name}", exc_info=True)
        return existing
    return None


async def _create_role(guild: discord.Guild, spec: PingRole) -> None:
    kwargs = {"name": spec.name, "reason": "ping-role create"}
    if spec.color is not None:
        kwargs["colour"] = discord.Colour.from_str(spec.color)
    try:
        await guild.create_role(**kwargs)
        log.info(f"created {spec.name!r} in {guild.name}")
    except discord.HTTPException:
        log.warning(f"could not create {spec.name!r} in {guild.name}", exc_info=True)
