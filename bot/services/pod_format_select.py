"""Discord selector for choosing a pod-draft format.

Shared by `/pod-format`, the lobby "Change Format" button, and the `!test format` preview.
Persistence is injected via the `on_apply` callback so the same view backs the live DB-write flow
and the in-memory testlobby sandbox. Format definitions live in the pure `pod_format` registry.
"""
from __future__ import annotations

from datetime import datetime
from typing import Awaitable, Callable

import discord
from discord import ui

from bot import emojis
from bot.commands.messages import MSG_SET_CODE_PLACEHOLDER
from bot.services import pod_format_interest as fi
from bot.services.pod_format import (
    FLEX_CODE,
    CHAOS_CODE,
    CUSTOM_FORMATS,
    PEASANT_CODE,
    SELECT_PLACEHOLDER,
    TENHAVEN_CODE,
    custom_formats,
    format_applied_message,
    format_display,
    is_write_in_cube,
    resolve_write_in,
)
from bot.sets import active_set_code, flashback_picker_sets, preview_picker_sets, previous_set_code, set_name_for


ApplyFormatCallback = Callable[[discord.Interaction, str], Awaitable[str | None]]

WRITE_IN_VALUE = "__format_write_in__"


def set_select_option(
    code: str, *, label: str, description: str, default: bool = False,
) -> discord.SelectOption:
    """A set-picker row carrying the set's keyrune symbol when its app emoji is loaded. Shared by the
    /draft launcher set picker and the pod Settings format picker so both render set rows identically."""
    return discord.SelectOption(
        label=label, value=code, description=description,
        emoji=emojis.set_symbol(code), default=default,
    )


def write_in_option(label_prefix: str) -> discord.SelectOption:
    """The 'write in any set code' launcher row, shared by the /draft set picker and the Settings
    format picker so its copy stays identical; `label_prefix` is 'Set' or 'Format' to match the picker."""
    return discord.SelectOption(
        label=f"{label_prefix}: Write-in Code", value=WRITE_IN_VALUE,
        description="A Set Code or a CubeCobra list",
    )


def write_in_cube_option(current_code: str, label_prefix: str = "Format") -> discord.SelectOption:
    return discord.SelectOption(
        label=f"{label_prefix}: {format_display(current_code)}", value=current_code,
        description="Custom Cube", emoji=fi.cube_emoji(), default=True,
    )


def format_options(current_code: str | None, when: datetime | None = None) -> list[discord.SelectOption]:
    """The format dropdown: active set, preview sets, cubes, flashback sets and a write-in, current one defaulted"""
    cur = (current_code or "").upper()
    active = active_set_code(when)
    preview = preview_picker_sets(when)
    recent = flashback_picker_sets(when)
    picker_sets = {seed.code for seed in preview} | {seed.code for seed in recent}
    known = {active, CHAOS_CODE, FLEX_CODE, previous_set_code(active)} | picker_sets | set(CUSTOM_FORMATS)
    options = [write_in_option("Format")]
    if is_write_in_cube(current_code):
        options.append(write_in_cube_option(current_code))
    elif cur and cur not in known:
        options.append(set_select_option(
            cur, label=f"Format: {cur}", description="Written-in set code", default=True,
        ))
    options.append(set_select_option(
        active, label=f"Format: {active}",
        description=f"Latest Set: {set_name_for(active)}", default=cur in ("", active),
    ))
    options.append(flex_select_option(label=f"Format: {FLEX_CODE}", default=cur == FLEX_CODE))
    for seed in preview:
        options.append(set_select_option(
            seed.code, label=f"Format: {seed.code}",
            description=f"Draft {seed.name}", default=(cur == seed.code),
        ))
    for fmt in custom_formats():
        if fmt.code == TENHAVEN_CODE and cur != TENHAVEN_CODE:
            continue
        options.append(discord.SelectOption(
            label=f"Format: {fmt.label}",
            value=fmt.code,
            description=f"CubeCobra: {fmt.cube_id}",
            emoji=emojis.set_symbol(fmt.code) or fi.cube_emoji(),
            default=(cur == fmt.code.upper()),
        ))
        if fmt.code == PEASANT_CODE:
            options.append(set_select_option(
                CHAOS_CODE, label=f"Format: {set_name_for(CHAOS_CODE)}",
                description="Mixed packs from every Arena set", default=(cur == CHAOS_CODE),
            ))
    outgoing = previous_set_code(active)
    if outgoing is not None:
        options.append(set_select_option(
            outgoing, label=f"Format: {outgoing}",
            description=f"Draft {set_name_for(outgoing)}", default=(cur == outgoing),
        ))
    for seed in recent:
        if seed.code == outgoing:
            continue
        options.append(set_select_option(
            seed.code, label=f"Format: {seed.code}",
            description=f"Draft {seed.name}", default=(cur == seed.code),
        ))
    select_option_limit = 25
    return options[:select_option_limit]


def flex_select_option(*, label: str, default: bool = False) -> discord.SelectOption:
    return discord.SelectOption(
        label=label, value=FLEX_CODE, description="The set players rank highest on their Set Tier Lists",
        emoji=fi.FLEXIBLE_EMOJI, default=default,
    )


class FormatSelectView(ui.View):
    def __init__(self, on_apply: ApplyFormatCallback, *, current_code: str | None = None) -> None:
        super().__init__(timeout=300)
        self.add_item(FormatSelect(on_apply, current_code))


class FormatSelect(ui.Select):
    def __init__(self, on_apply: ApplyFormatCallback, current_code: str | None) -> None:
        super().__init__(
            placeholder=SELECT_PLACEHOLDER, options=format_options(current_code),
            min_values=1, max_values=1,
        )
        self._on_apply = on_apply

    async def callback(self, interaction: discord.Interaction) -> None:
        code = self.values[0]
        if code == WRITE_IN_VALUE:
            await interaction.response.send_modal(FormatWriteInModal(self._apply_write_in))
            return
        await interaction.response.defer()
        await self._apply_and_refresh(interaction, code)

    async def _apply_write_in(self, interaction: discord.Interaction, code: str) -> None:
        await interaction.response.defer()
        await self._apply_and_refresh(interaction, code)

    async def _apply_and_refresh(self, interaction: discord.Interaction, code: str) -> None:
        err = await self._on_apply(interaction, code)
        if err:
            await interaction.edit_original_response(content=f"⚠️ {err}", view=None)
            return
        await interaction.edit_original_response(
            content=format_applied_message(code),
            view=FormatSelectView(self._on_apply, current_code=code),
        )


class FormatWriteInModal(ui.Modal, title="Write in a format"):
    code = ui.TextInput(
        label="Set code or CubeCobra cube",
        placeholder=f"{MSG_SET_CODE_PLACEHOLDER} or a CubeCobra name or link",
        min_length=1,
        max_length=200,
        required=True,
    )

    def __init__(self, on_code: Callable[[discord.Interaction, str], Awaitable[None]]) -> None:
        super().__init__()
        self._on_code = on_code

    async def on_submit(self, interaction: discord.Interaction) -> None:
        resolved = resolve_write_in(self.code.value)
        if resolved is None:
            await interaction.response.send_message(
                "⚠️ Enter a set code or a CubeCobra cube name or link", ephemeral=True,
            )
            return
        await self._on_code(interaction, resolved)
