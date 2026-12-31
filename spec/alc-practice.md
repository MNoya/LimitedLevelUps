# ALC Practice pods

Last updated: 2026-12-31. Update this date whenever a rule below changes.

ALC Practice pods help players prepare for the Arena Limited Championship on 2027-01-16 and 2027-01-17, which drafts Reality Fracture (`FRA`) and Star Trek (`TRK`). They are pod drafts where players qualified for the event sit first and the table always holds 8, like the event itself.

This is a temporary feature. The last practice day is 2027-01-15, and "After the tournament" at the end lists what stops alone and what to delete.

Where this document and the code disagree, the code is right. Bot messages are named here by what they do, and their exact wording lives in the code.

## Words used here

| Word | Meaning |
|---|---|
| Qualified | Has the `ALC Practice` Discord role |
| ALC table | A pod with "ALC Practice" in its name. Every rule on this page applies to it |
| Normal pod | A table for the extra players, named like any other pod. None of the seat rules apply to it |
| Confirmed | Pressed Confirm or Join Draft, signed up in the last hour before the start, or joined the Draftmancer lobby under a name linked to their Discord account |
| Pending | Said Yes but isn't confirmed |
| Waitlist | Confirmed, but past the 8th seat of an ALC table |
| Final | The moment after which nobody can lose a seat to another player |
| No-show | Had a seat when seats became final and wasn't in the lobby |
| Later table | A table of the same signup with a higher number, ALC or normal |

## When they happen

`PRACTICE_RUNS` in `bot/services/pod_practice.py` holds the dates, formats, role, private thread and review forum.

| Source | When | Format |
|---|---|---|
| Rotation | Every second day from 2026-12-08, in the Early and Late slots | TRK and FRA take turns |
| Weekend pod | Saturday and Sunday at 8 AM Pacific, posted a day ahead | FRA |
| `/draft`, scheduled | Any time inside the run | TRK or FRA, with the ALC Practice button on |
| `/draft`, queue | Any time inside the run, starts when 8 players join | TRK or FRA, with the ALC Practice button on |

- The ALC Practice button is on and locked when the chosen slot is already a practice slot. It starts on when `/draft` runs in the private practice thread.
- A pod counts as practice because of its name, set and date, in `practice_for_event`. Nothing in the database marks it. Renaming a pod can turn the rules on or off.
- Pings about these pods go to the `ALC Practice` role in place of the Early or Late role.

**Getting the role:** joining the private practice thread grants it, until the last practice day. Leaving the thread doesn't remove it. A moderator does that by hand.

## Seat rules

1. **Order:** qualified players first, then everyone else. Inside each group, signup time decides. Pressing Leave and signing up again keeps the original signup time.
2. **Only confirmed players get a seat.** A pending qualified player has no seat, whatever their signup time.
3. **An ALC table holds 8.** Never 6 or 10 by design, though it can start with fewer.
4. **Second ALC table:** opens when at least 4 qualified players are left after the first 8, so with 12 or more, and at least 6 confirmed players are left to sit there. The same rule adds a third.
5. **Normal pod:** with fewer than 4 qualified players left over, the extra players get a normal pod of 6 to 10, once there are at least 6 of them.
6. **Waitlist:** fewer than 6 left over means they wait, on the last ALC table.
7. **Until seats are final, a qualified player can take the seat of the last non-qualified player.** Two qualified players, or two non-qualified players, never take seats from each other in a full lobby.
8. **A full lobby protects the players inside it.** If a waitlisted player joined through the public link and filled the lobby, they keep the seat over an earlier signup of the same group who arrives later.

What the planner makes, from `practice_plan` in `bot/services/pod_confirm.py`:

| Confirmed | Qualified | Tables | Waitlist |
|---|---|---|---|
| 9 | 9 | ALC 8 | 1 |
| 13 | 7 | ALC 8 | 5 |
| 13 | 13 | ALC 8 | 5 |
| 14 | 7 | ALC 8, normal 6 | 0 |
| 18 | 11 | ALC 8, normal 10 | 0 |
| 14 | 12 | ALC 8, ALC 6 | 0 |
| 18 | 12 | ALC 8, ALC 8 | 2 |
| 20 | 12 | ALC 8, ALC 8 | 4 |
| 22 | 12 | ALC 8, ALC 8, normal 6 | 0 |

### Why these rules

- **Fewest pods was tried and dropped on 2026-12-28.** From 2026-12-26 to 2026-12-28, seats went to whoever played fewer pods that week. Players who planned their day around a pod lost seats to people who signed up an hour before it. Don't bring it back without asking the owner.
- **12 qualified, not 14:** 4 leftover qualified players are enough to treat the second table as practice.
- **The bot asks people to leave as little as possible.** On 2026-12-28 it asked players to leave when 8 were ready to start, and that annoyed them.

## Timeline

| Moment | What happens |
|---|---|
| 60 minutes before | The roster card asks everyone to confirm |
| 10 minutes before, up to 10 players expected | The lobby opens. One table |
| 10 minutes before, more than 10 expected | Nothing opens. The bot pings everyone to confirm |
| 5 minutes before | Tables open if everyone answered and every table is full with nobody waiting |
| Any time before the start | An Organizer can press Open Tables |
| Start time | Tables open if they haven't. A pod set to open by hand keeps waiting for the Organizer |
| Start time, or 5 minutes after the tables opened if that is later | Seats are final |

"Expected" is confirmed plus pending. Maybes don't count.

**At the split:** Table 1 gets its own thread and the old card becomes a board of all tables. Pending players and Maybes go to the last table.

**When seats become final:** players who aren't in the lobby lose their seats, and the waitlist takes them in order. Whoever is in the lobby is safe from then on, also from qualified players. A no-show goes to the end of the line, and can still take a seat that is free when they arrive. If the table is short, it calls for a sub.

**After a bot restart:** the bot reads the opening time back from its own lobby message. If seats were already final, it keeps the seats of whoever is in the lobby.

**Queues are different:** they never call for a sub. Everyone who joined counts as confirmed, and the lobby opens as soon as 8 join. Seats never become final by time, so a qualified player can take a non-qualified seat until the Ready Check. The Ready Check still waits for a missing qualified player for at most 5 minutes.

## Calling for a sub

This does what an Organizer often does by hand: look at who is at which table and ask the right person to move. It is a best guess, made once per table. It only asks. Nobody is moved, removed or blocked by it, and players can always sort it out in chat.

It runs when an ALC table's seats become final, at least one seat holder is missing, the lobby isn't full and at least 6 players are in or called from its waitlist. The bot asks the first group below that has someone, and moves on to the next group only if seats are still left:

1. **Waitlist** of any table of the signup, in order. One player per seat.
2. **Qualified players on a later table**, in signup order, one per seat. A full table of qualified players matters more than two mixed ones.
3. **Pending players and Maybes** of every table, all at once.

- The first to join gets the seat. Players already in a Draftmancer lobby are never asked in groups 1 and 3.
- **A later table keeps its players** when it has exactly 8, when its Ready Check is running or its draft started, or when it has more than 8 and would be left with an odd number.
- Only a later table gives players up. Otherwise two short tables would ask each other.
- **After the move**, the roster follows the player and the table they left calls for a sub of its own, from groups 1 and 3.
- **Nobody to ask:** the call goes once, without pings, to the thread where the signup gathered.
- If looking up the other tables fails, the bot still posts the call and pings the table's own waitlist.

| Table 1 and Table 2 when seats are final | Who is asked |
|---|---|
| 7, with 1 on the waitlist | The waitlisted player |
| 7 and 7, or 7 and 6 | The first qualified player on Table 2 |
| 7 and 9 | The first qualified player on Table 2 |
| 6 and 10 | The first two qualified players on Table 2 |
| 7 and 10 | Pending players and Maybes |
| 7 and 8 | Pending players and Maybes |
| 7, and Table 2 in a Ready Check | Pending players and Maybes |

**Why a table of 6 gives a player up:** on 2026-12-24 and 2026-12-30, Table 1 had 7 and players moved someone from a later table of about 6. Both later tables found another player in a few minutes.

## Who gets pinged

The rule behind all of this: never invite anyone past the 8th seat.

| Message | Who |
|---|---|
| Lobby opens, 8 or more confirmed | Pings the 8 seated players. Lists the waitlist by name, without pings |
| Lobby opens, fewer than 8 confirmed | One table: pings everyone who said Yes. After a split: pings the confirmed players |
| Lobby opens, nobody confirmed | Pings everyone who said Yes. There is no waitlist, because nobody was seated ahead of anyone |
| Direct message with the link | The same players. Maybes get it too, only with one table and a seat open |
| "Waiting on", once, in the last 5 minutes before the start | Names the missing players. Pings them if the lobby has been open for 4 minutes. Includes pending players only while a seat is open |
| A seat opens | Pings the next player on the waitlist |
| Seats are final and the table is short | Pings the players from "Calling for a sub", with the link and no button |
| A table gave a player up | The same call in its own thread, in place of the message 2 minutes after the start |
| A qualified player needs a seat in a full lobby | Pings the player who has to leave |
| 2 minutes after the start, after a split, table still short and no waitlist | Pings pending players and Maybes. It happens earlier on a table planned for fewer than 8, once its confirmed players are in the lobby |

## What each button does

| Button | Result |
|---|---|
| Confirm | Confirms on the player's own table, from any card. Refused after the start once the lobby is open |
| Join Draft | Confirms and gives the personal link. On the waitlist, it says the player's place and gives no link. If a normal pod of the same signup has a seat, it moves the player there. A player the table called as a sub gets its link |
| Leave | Gives up the seat, removes the player from the lobby and calls the next one |
| Leave Draftmancer | Shown when the bot asks someone to make room. It only leaves the lobby, and the reply says if another table has a seat |
| 📋, Organizers | Marks players as confirmed or out |
| Start Ready Check | Blocked until seats are final while a seated qualified player is missing, unless 8 qualified players are already in the lobby |

**A late qualified player on a normal pod** moves to an ALC table that still seats a non-qualified player. Confirm does it until the start time. Join Draft does it until seats are final, which matters when the tables open at the start time.

## Worked example

14 players confirmed, 7 of them qualified. Johnny is qualified but pending, so the bot waits. Tables open at the start time, 19:00, and seats are final at 19:05.

1. Table 1 gets the 7 qualified players and Zeno, the first non-qualified signup. Table 2 is a normal pod with the other 6, and Johnny is pending there.
2. At 19:02 Johnny presses Confirm. It is refused, because the lobby is open, and nobody moves.
3. Johnny presses Join Draft and moves to Table 1. Zeno is now first on its waitlist.
4. If Table 1's lobby is full, the bot asks Zeno to leave it. The reply says Table 2 has a seat.
5. Zeno presses Join Draft and gets a seat and the link for Table 2.

If Johnny does nothing, Zeno keeps the seat.

## After the draft

- The bot posts the link to every decklist in the pod thread, and players can post deck screenshots right away. Normal pods wait for the final round.
- Each round's direct message comes with a link to the opponent's deck.
- After the podium, the bot opens a review post in the private forum with the standings, decks and pick highlights. It adds the pod's qualified players and links the post in the pod thread.
- The site has a board of these pods at `/pods/ALC-PRACTICE`.

## Known limits

- A player who only says in chat that they are leaving keeps the seat until an Organizer marks them as out or seats become final.
- Joining the lobby confirms only players whose Draftmancer name is linked to a Discord account.
- A player called from the waitlist can be asked to leave minutes later for a late qualified player. The owner accepted this.
- Each table calls for a sub once. If the players it asked don't come, or another player leaves later, an Organizer takes over.
- Maybes are pinged together, so a non-qualified one can take the seat before a qualified one.
- Queue pods don't call for a sub. Ten of them started 5 to 28 minutes late between 2026-12-26 and 2026-12-30. The idea is on the board.
- `!pod` counts players in the lobby, not confirmed ones, so it can ask for players when 8 are confirmed. The owner decided not to change it.

## Where the code lives

| Part | File |
|---|---|
| Dates, formats, role, what counts as practice | `bot/services/pod_practice.py` |
| Table sizes | `practice_plan` in `bot/services/pod_confirm.py` |
| Seat order, tables of one signup, which table a press goes to | `bot/services/pod_staging.py` |
| Seats and waitlist while the lobby is open | `bot/services/pod_seat_list.py` |
| Who is asked to be a sub | `bot/services/pod_sub_call.py` |
| When seats are final, Ready Check wait, confirming by joining | `practice_table_hold` and the functions next to it in `bot/services/pod_draft_manager.py` |
| Opening the lobby and who gets pinged | `open_ondemand_lobby` and `_lobby_rosters` in `bot/services/pod_launch.py` |
| Splitting into tables | `bot/commands/pod_stage.py` |
| Join Draft and leaving | `bot/services/pod_join_button.py`, `bot/services/pod_leave.py` |
| "Waiting on" | `bot/tasks/pod_organizer.py` |
| Weekend pods | `bot/tasks/practice_pods.py` |
| Role from the private thread | `bot/commands/roles.py` |
| Review post | `bot/services/practice_review_post.py`, `bot/services/practice_pick_highlights.py` |
| Site board | `PRACTICE_BOARDS` in `frontend/src/data/podFormats.ts` |

Tests that hold the rules: `test_pod_confirm.py`, `test_pod_seat_list.py`, `test_pod_split_tables.py`, `test_pod_rider_window.py`, `test_pod_practice.py`, `test_pod_sub_call.py` and `test_pod_sub_scenarios.py` in `bot/tests`. The last one plays a split from the end of the wait to the move, with real rosters.

Previews on the test server: `!test tables` for the roster cards, `!test seatlist` for the lobby messages in order, `!test practicehold` for the Ready Check wait.

## After the tournament

**Stops alone after 2027-01-15, with no deploy:** the rotation, the weekend pods, the `/draft` button, the seat rules on new pods, the role from the thread, the green days on the schedule and the "live" mark on the site board.

**By hand in Discord:** the `ALC Practice` role stays on every member, and the private thread and review forum stay open.

**To delete the feature:**

1. Ask the owner whether to keep it for a later championship. A new run only needs a new entry in `PRACTICE_RUNS` and `PRACTICE_BOARDS`.
2. Decide on the site board. It is the only page that groups these pods, and it reads old pods by name, so deleting it hides nothing else.
3. Delete `pod_practice.py`, `practice_pods.py`, `pod_seat_list.py`, `pod_sub_call.py`, `practice_review_post.py`, `practice_pick_highlights.py`, their tests and previews, the `ALC_BUCKET` in `pod_signals.py` and the role in `ping_roles.py`. Then search for `practice` and remove each branch.
4. `signup_tables_sync` goes back to being `pod_family_sync`, because only practice signups split into pods with two names.
5. Delete this file.

**Keep, because every pod uses it:** removing drafting players from queues, the "Waiting on" ping, the count in the lobby message, the Start Ready Check button class and refreshing the lobby after an Organizer's edit.
