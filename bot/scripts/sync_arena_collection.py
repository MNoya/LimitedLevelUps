import argparse
import csv
import getpass
import json
import os
import subprocess
import time
from datetime import datetime
from pathlib import Path

from bot.services.arena_collection import ArenaCard, ArenaSnapshot, load_arena_cards, parse_snapshot
from bot.services.arena_log import read_log_facts
from bot.services.arena_upload import ArenaUploader, KeyRejected, TrackerState, tracker_state

LIVE_SERVER = "https://dischordleaderboard-production.up.railway.app"
SETTINGS_FILE = Path.home() / ".config/llu-arena-sync/settings.json"
READER = Path(__file__).parents[2] / "tools/arena-collection/target/release/arena-collection"
STEAM_APPS = Path.home() / ".steam/debian-installation/steamapps"
ARENA_RAW_DIR = STEAM_APPS / "common/MTGA/MTGA_Data/Downloads/Raw"
ARENA_LOG = (
    STEAM_APPS / "compatdata/2141910/pfx/drive_c/users/steamuser/AppData/LocalLow/Wizards Of The Coast/MTGA/Player.log"
)


def main() -> None:
    parser = argparse.ArgumentParser(description="Send the collection of the running MTG Arena client to the tracker")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--save-key", action="store_true", help="Store the sync key created on the All Sets page")
    mode.add_argument("--apply", action="store_true", help="Send once. Without it, print the plan only")
    mode.add_argument("--watch", action="store_true", help="Send each change within a minute until MTGA closes")
    parser.add_argument("--server", default=LIVE_SERVER, help="Server the saved key belongs to")
    parser.add_argument("--settings", type=Path, default=SETTINGS_FILE, help="File holding the server and sync key")
    parser.add_argument("--export", type=Path, metavar="DIR", help="Also write a CSV and a Moxfield list")
    args = parser.parse_args()

    if args.save_key:
        save_settings(args.settings, args.server, getpass.getpass("Sync key: ").strip())
        print(f"saved to {args.settings}")
        return
    if args.watch:
        ArenaWatcher(saved_uploader(args.settings)).run()
        return

    try:
        snapshot = read_running_arena()
    except ArenaUnreadable as error:
        raise SystemExit(str(error))
    cards = load_arena_cards(newest_card_database())
    state = tracker_state(cards, snapshot, read_log_facts(ARENA_LOG))
    owned = sum(entry.owned > 0 for entry in state.entries)
    print(f"{owned} of {len(state.entries)} cards owned, Arena build {state.arena_build}")
    for set_code, inputs in (state.inputs_by_set or {}).items():
        print(f"{set_code}: {inputs}")
    if args.export:
        export_files(args.export, cards, snapshot.copies_by_grp_id)
        print(f"exported to {args.export}")
    if args.apply:
        print(f"changed {saved_uploader(args.settings).send(state)} cards")
    else:
        print("dry run, nothing sent. Re-run with --apply")


class ArenaWatcher:
    POLL_SECONDS = 60
    RETRY_SECONDS = 600

    def __init__(self, uploader: ArenaUploader):
        self._uploader = uploader
        self._latest: TrackerState | None = None
        self._retry_at = 0.0

    def run(self) -> None:
        arena_seen = False
        while True:
            state = self._read_state()
            if state:
                arena_seen = True
                self._latest = state
                if time.monotonic() >= self._retry_at:
                    self._send_changes()
            elif arena_seen and not arena_is_running():
                self._send_changes()
                return
            time.sleep(self.POLL_SECONDS)

    def _read_state(self) -> TrackerState | None:
        try:
            snapshot = read_running_arena()
            return tracker_state(load_arena_cards(newest_card_database()), snapshot, read_log_facts(ARENA_LOG))
        except (ArenaUnreadable, ValueError, OSError):
            return None

    def _send_changes(self) -> None:
        if self._latest is None or not self._uploader.has_changes(self._latest):
            return
        try:
            changed = self._uploader.send(self._latest)
        except KeyRejected as error:
            raise SystemExit(str(error))
        except OSError as error:
            self._retry_at = time.monotonic() + self.RETRY_SECONDS
            log(f"sync failed, next try in {self.RETRY_SECONDS // 60} minutes: {error}")
            return
        log(f"synced {changed} changed cards")


def save_settings(settings_file: Path, server: str, key: str) -> None:
    settings_file.parent.mkdir(parents=True, exist_ok=True)
    settings_file.touch(mode=0o600)
    settings_file.chmod(0o600)
    settings_file.write_text(json.dumps({"server": server, "key": key}))


def saved_uploader(settings_file: Path) -> ArenaUploader:
    if not settings_file.exists():
        raise SystemExit("No sync key saved. Create one on the All Sets page, then run this with --save-key")
    settings = json.loads(settings_file.read_text())
    return ArenaUploader(settings["server"], settings["key"])


class ArenaUnreadable(Exception):
    pass


def read_running_arena() -> ArenaSnapshot:
    result = subprocess.run([READER], capture_output=True, text=True)
    if result.returncode != 0:
        raise ArenaUnreadable(result.stderr.strip())
    return parse_snapshot(result.stdout)


def arena_is_running() -> bool:
    return subprocess.run(["pgrep", "-x", "MTGA.exe"], capture_output=True).returncode == 0


def log(message: str) -> None:
    print(f"{datetime.now().isoformat(timespec='seconds')} {message}", flush=True)


def newest_card_database() -> Path:
    databases = sorted(ARENA_RAW_DIR.glob("Raw_CardDatabase_*.mtga"), key=os.path.getmtime)
    if not databases:
        raise SystemExit(f"No Arena card database in {ARENA_RAW_DIR}")
    return databases[-1]


def export_files(directory: Path, cards: dict[int, ArenaCard], copies_by_grp_id: dict[int, int]) -> None:
    owned = [(cards[grp_id], copies) for grp_id, copies in copies_by_grp_id.items() if grp_id in cards]
    owned.sort(key=lambda pair: (pair[0].set_code, pair[0].name))
    directory.mkdir(parents=True, exist_ok=True)
    with open(directory / "collection.csv", "w", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(["name", "set", "collector_number", "rarity", "count"])
        for card, copies in owned:
            writer.writerow([card.name, card.set_code, card.collector_number, card.rarity, copies])
    with open(directory / "collection_moxfield.txt", "w") as output:
        for card, copies in owned:
            output.write(f"{copies} {card.name} ({card.set_code}) {card.collector_number}\n")


if __name__ == "__main__":
    main()
