from bot.scripts import backup_db


def test_prune_keeps_the_newest_weeks_and_the_latest_older_month_opener(tmp_path):
    names = [
        "dischord-20261004-000000.dump", "dischord-20261011-000000.dump", "dischord-20261101-000000.dump",
        "dischord-20261108-000000.dump", "dischord-20261115-000000.dump", "dischord-20261122-000000.dump",
        "dischord-20261129-000000.dump", "dischord-20261206-000000.dump",
    ]
    for name in names:
        (tmp_path / name).write_bytes(b"")
    (tmp_path / "notes.txt").write_text("unrelated")

    backup_db.prune(tmp_path, keep=4, monthly=1)

    assert sorted(path.name for path in tmp_path.iterdir()) == [
        "dischord-20261101-000000.dump", "dischord-20261115-000000.dump", "dischord-20261122-000000.dump",
        "dischord-20261129-000000.dump", "dischord-20261206-000000.dump", "notes.txt",
    ]
