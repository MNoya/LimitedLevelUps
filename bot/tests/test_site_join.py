from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from bot.commands.test_group import HALL_OF_FAME
from bot.models import Player
from bot.services.site_join import SiteIdentity, SiteJoin


def test_ensure_player_persists_one_tokenless_player_per_discord_account(clean_db, engine):
    sessions = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    site_join = SiteJoin(sessions, client=None, announce=None)
    name = HALL_OF_FAME[0]
    identity = SiteIdentity("111", name.lower(), name, None)

    first = site_join.ensure_player(identity)
    second = site_join.ensure_player(identity)

    with sessions() as session:
        players = session.execute(select(Player)).scalars().all()
    assert first == second
    assert [(p.slug, p.seventeenlands_token, p.active) for p in players] == [(first, None, True)]
