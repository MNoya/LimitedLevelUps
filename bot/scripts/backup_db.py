"""Dump the database to a timestamped pg_dump file, verify it lists back and prune the oldest

    DATABASE_URL=postgresql://... python -m bot.scripts.backup_db --out-dir backups --keep 4 --monthly 2
"""
from __future__ import annotations

import argparse
import logging
import os
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL, make_url

from bot.config import settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
log = logging.getLogger("backup_db")

DUMP_PREFIX = "dischord-"
DUMP_SUFFIX = ".dump"
BACKED_UP_SCHEMAS = ("public", "auth")


def main() -> None:
    parser = argparse.ArgumentParser(description="pg_dump the database into a local folder")
    parser.add_argument("--out-dir", default="backups", type=Path)
    parser.add_argument("--keep", default=4, type=int, help="newest dumps to keep")
    parser.add_argument("--monthly", default=2, type=int, help="older first-of-month dumps to keep on top")
    args = parser.parse_args()

    args.out_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    args.out_dir.chmod(0o700)
    url = make_url(settings.database_url).set(drivername="postgresql")
    schemas = present_schemas(url)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    path = args.out_dir / f"{DUMP_PREFIX}{stamp}{DUMP_SUFFIX}"

    dump(url, schemas, path)
    tables = listed_tables(path)
    log.info(f"wrote {path} ({path.stat().st_size / 1_048_576:.1f} MB, {tables} tables, schemas {', '.join(schemas)})")
    for removed in prune(args.out_dir, args.keep, args.monthly):
        log.info(f"pruned {removed.name}")


def present_schemas(url: URL) -> list[str]:
    engine = create_engine(url)
    with engine.connect() as connection:
        rows = connection.execute(
            text("select schema_name from information_schema.schemata where schema_name = any(:names)"),
            {"names": list(BACKED_UP_SCHEMAS)},
        ).scalars().all()
    engine.dispose()
    return [schema for schema in BACKED_UP_SCHEMAS if schema in rows]


def dump(url: URL, schemas: list[str], path: Path) -> None:
    schema_args = [arg for schema in schemas for arg in ("--schema", schema)]
    partial = path.with_suffix(".partial")
    connection_args = [
        "--host", url.host or "localhost", "--port", str(url.port or 5432),
        "--username", url.username or "postgres", "--dbname", url.database or "postgres",
    ]
    command = ["pg_dump", "--format=custom", "--no-owner", "--no-privileges", *connection_args, *schema_args]
    try:
        subprocess.run([*command, "--file", str(partial)], check=True, capture_output=True, text=True, env=_pg_env(url))
    except subprocess.CalledProcessError as error:
        partial.unlink(missing_ok=True)
        stderr = _scrubbed(error.stderr or "", url.password).strip()
        raise SystemExit(f"pg_dump failed with exit code {error.returncode}: {stderr}") from None
    partial.chmod(0o600)
    partial.rename(path)


def listed_tables(path: Path) -> int:
    listing = subprocess.run(["pg_restore", "--list", str(path)], check=True, capture_output=True, text=True).stdout
    return sum(1 for line in listing.splitlines() if " TABLE DATA " in line)


def prune(out_dir: Path, keep: int, monthly: int) -> list[Path]:
    dumps = sorted(out_dir.glob(f"{DUMP_PREFIX}*{DUMP_SUFFIX}"), reverse=True)
    recent = dumps[:keep]
    month_openers = [path for path in _first_dump_of_each_month(dumps) if path not in recent]
    kept = set(recent) | set(month_openers[:monthly])
    stale = [path for path in dumps if path not in kept]
    for path in stale:
        path.unlink()
    return stale


def _first_dump_of_each_month(newest_first: list[Path]) -> list[Path]:
    openers: dict[str, Path] = {}
    for path in newest_first:
        month = path.name[len(DUMP_PREFIX) : len(DUMP_PREFIX) + 6]
        openers[month] = path
    return list(openers.values())


def _pg_env(url: URL) -> dict[str, str]:
    env = {**os.environ, "PGPASSWORD": url.password or ""}
    sslmode = url.query.get("sslmode")
    if isinstance(sslmode, str):
        env["PGSSLMODE"] = sslmode
    return env


def _scrubbed(message: str, password: str | None) -> str:
    if not password:
        return message
    return message.replace(password, "***")


if __name__ == "__main__":
    main()
