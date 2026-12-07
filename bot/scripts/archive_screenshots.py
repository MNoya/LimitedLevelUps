"""Download the screenshots of trophy decks, pod 3-0s and /trophy posts, into a local folder, skipping saved ones

    DATABASE_URL=... DISCORD_BOT_TOKEN=... python -m bot.scripts.archive_screenshots --out-dir screenshots
"""
from __future__ import annotations

import argparse
import http.client
import logging
import time
import urllib.request
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

from sqlalchemy import select

from bot.config import settings
from bot.database import SessionLocal
from bot.models import PodDraftParticipant, SelfReportedEvent
from bot.services.pod_drafts import POD_TROPHY_WINS, pod_record_wins
from bot.services.discord_attachments import USER_AGENT, refresh_attachment_urls

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
log = logging.getLogger("archive_screenshots")

DOWNLOAD_SPACING_S = 0.2


def main() -> None:
    parser = argparse.ArgumentParser(description="Archive Discord-hosted trophy screenshots to disk")
    parser.add_argument("--out-dir", default="screenshots", type=Path)
    parser.add_argument("--limit", type=int, help="stop after this many new downloads")
    args = parser.parse_args()
    if settings.discord_bot_token is None:
        raise SystemExit("DISCORD_BOT_TOKEN must be set to refresh expired attachment URLs")

    missing = [(path, url) for path, url in stored_screenshots(args.out_dir) if not path.exists()]
    if args.limit is not None:
        missing = missing[: args.limit]
    log.info(f"{len(missing)} screenshots to download into {args.out_dir}")
    refreshed = refresh_attachment_urls([url for _, url in missing], settings.discord_bot_token.get_secret_value())

    saved = 0
    for path, url in missing:
        try:
            save(refreshed.get(url, url), path)
        except (OSError, http.client.HTTPException) as error:
            log.warning(f"could not download {path.name}: {error}")
            continue
        saved += 1
        time.sleep(DOWNLOAD_SPACING_S)
    log.info(f"saved {saved} of {len(missing)}")


def stored_screenshots(out_dir: Path) -> list[tuple[Path, str]]:
    with SessionLocal() as session:
        decks = session.execute(
            select(PodDraftParticipant.id, PodDraftParticipant.deck_screenshot_url)
            .where(PodDraftParticipant.deck_screenshot_url.isnot(None), pod_record_wins() >= POD_TROPHY_WINS)
        ).all()
        trophies = session.execute(
            select(SelfReportedEvent.id, SelfReportedEvent.screenshot_url)
            .where(SelfReportedEvent.screenshot_url.isnot(None))
        ).all()
    rows = [(out_dir / "pod-trophies", row_id, url) for row_id, url in decks]
    rows += [(out_dir / "self-reported", row_id, url) for row_id, url in trophies]
    return [(folder / archive_name(row_id, url), url) for folder, row_id, url in rows]


def archive_name(row_id: str, url: str) -> str:
    suffix = PurePosixPath(urlsplit(url).path).suffix.lower() or ".png"
    return f"{row_id}{suffix}"


def save(url: str, path: Path) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        body = response.read()
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(path.suffix + ".partial")
    partial.write_bytes(body)
    partial.rename(path)


if __name__ == "__main__":
    main()
