"""Every user-facing string in a pod's reminder timeline, in one place so the voice stays aligned.

A pod hits these in order: the recruiting nudge across its states, the launcher slot fire ping, the
roster reminder, the lobby-open post, and the fired record. The inline reminder lines share one shape:

    {hello}{name} <t:{unix}:R> {state} {manat} [**{cta}**]({url})

The manat emoji separates the status from the action link. Builders in pod_schedule.py,
pod_daily_poll.py and pod_draft_reminder.py format these constants; new reminder copy belongs here, next
to its siblings, not back in those modules. A line naming a pod takes an already bold `{name}` because
`pod_schedule.render_pod_name` places the format symbol around it, and follows it with a space so the
symbol does not touch the next word.
"""

TEAM_DRAFT_ASK = "to fire a Team Draft"
FULL_POD_ASK = "for a full Pod Draft"

RECRUITING_SHORT = (
    "{hello}{name} <t:{unix}:R> needs **{needed} more player{plural}** {ask} "
    "{manat} [**Sign up here**]({jump_url})"
)

RECRUITING_READY = (
    "{hello}{name} <t:{unix}:R> has ✅ {yes}{maybe}{tail} {manat} "
    "[**Sign up here**]({jump_url})"
)

RECRUITING_MAYBE = " 🤷 {maybe}"

RECRUITING_SECOND_TABLE = " - join the 2nd table!"

STAGED_TABLE_SHORT = (
    "{hello}{name} starts <t:{unix}:R> and needs **{needed} more player{plural}** to draft "
    "{manat} [**Join here**]({thread_url})"
)

SLOT_FIRE_PING = "{mention} starts <t:{unix}:R>"

SLOT_SHORT_LEAD = "⏳ "
SLOT_SHORT_CLOSED = "⚠️ {name} is canceled {mentions}"
SLOT_SHORT_OFF_DM_SOLO = "⚠️ {name} is canceled, you were the only sign up"
SLOT_SHORT_OFF_DM_PAIR = "⚠️ {name} is canceled, only you and {other} signed up"

ROSTER_REMINDER_TITLE = "🔔 Pod Draft Starting Soon"
ROSTER_REMINDER_MARK = "### 🔔"
ROSTER_REMINDER_HEADLINE = ROSTER_REMINDER_MARK + " **{name}** <t:{unix}:R>"
ROSTER_REMINDER_HEADLINE_COUNT = ROSTER_REMINDER_HEADLINE + " ✅ {count}"

LOBBY_OPEN_HEADLINE = "**Join the Draftmancer session:**"
LOBBY_ARENA_NAME = (
    "Set your **Arena name** (like `YourName#12345`) as your Draftmancer name or use **Join Draft** "
    "below for your personal link"
)
LOBBY_OPEN = (
    "➡️ {headline} <{url}>"
    "{mentions}"
)

LOBBY_OPEN_TABLE = (
    "➡️ {headline} <{url}>\n"
    "➡️ or **{button}** below for your personal link"
    "{mentions}"
)

LOBBY_OPEN_SEATED = "**{seated}**"
MSG_MAKE_ROOM = "⚠️ {leaving} please leave the Draftmancer lobby so {arriving} can join"
LOBBY_OPEN_CONFIRMED = "✅ **Confirmed ({count}):** {mentions}"
LOBBY_OPEN_WAITLIST = "🪑 **Waitlist ({count}):** {names}"

STAGED_TABLES_TITLE = "### 🪑 {count} Tables Created"
STAGED_TABLES_ROW = "### {link}"

ATTENDANCE_HOLD = (
    "➡️ Please **{button}** if you are coming{gap}👥 **{count} players** signed up"
    "{mentions}"
)
ATTENDANCE_HOLD_MAYBE = "🤷 {mentions}"

DRAFT_STARTED = (
    "{hello}{name} started with **{count} {players}** {manat} [**Event Thread**]({thread_url})"
)

RALLY_LOBBY = (
    "{thread_url} needs **{needed} more player{plural}** {ask}{waiting} in the {manat} "
    "[**Draftmancer Lobby**]({session_url})"
)

RALLY_LOBBY_WAITING = ", {seated} waiting"

RALLY_QUEUE = (
    "{hello}{name} needs **{needed} more player{plural}** to start, {seated} waiting "
    "{manat} [**Sign up here**]({jump_url})"
)

RALLY_QUEUE_JUST_OPENED = "{hello}{name} is open {manat} [**Sign up here**]({jump_url})"

RALLY_TABLE = (
    "{hello}{name} needs **{needed} more player{plural}** to fire, {seated} waiting "
    "{manat} [**Join here**]({jump_url})"
)

RALLY_NO_POD = (
    "{hello}No pod is gathering right now {manat} [**Today's Launcher**]({launcher_url})\n"
    "Use `/draft` to open one"
)

RALLY_NO_POD_NO_LAUNCHER = "{hello}No pod is gathering right now. Use `/draft` to open one"

FINAL_REPORT_PING = "Please don't forget to report your {round_ref} match result {mentions}"
FINAL_REPORT_ROUND_LINK = "[__**Round {round_num}**__]({url})"
FINAL_REPORT_ROUND_PLAIN = "Round {round_num}"
