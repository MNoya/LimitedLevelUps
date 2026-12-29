from uuid import uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    PrimaryKeyConstraint,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, relationship
from sqlalchemy.sql import func, text


class Base(DeclarativeBase):
    pass


class P0P1Entry(Base):
    __tablename__ = "p0p1_entries"

    user_id    = Column(UUID(as_uuid=True), nullable=False)
    set_code   = Column(Text, nullable=False)
    slot       = Column(Text, nullable=False)
    card_name  = Column(Text, nullable=False)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "set_code", "slot"),
    )


class P0P1Voter(Base):
    __tablename__ = "p0p1_voters"

    user_id    = Column(UUID(as_uuid=True), primary_key=True)
    name       = Column(Text, nullable=False)
    avatar_url = Column(Text, nullable=True)


class P0P1Ratings(Base):
    __tablename__ = "p0p1_ratings"

    set_code    = Column(Text, nullable=False)
    phase       = Column(Text, nullable=False)
    date_start  = Column(Date, nullable=False)
    date_end    = Column(Date, nullable=False)
    cards       = Column(JSONB, nullable=False)
    captured_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("set_code", "phase"),
        CheckConstraint("phase IN ('midway', 'final')", name="ck_p0p1_ratings_phase"),
    )


class FantasyEvent(Base):
    __tablename__ = "fantasy_events"

    code                = Column(Text, primary_key=True)
    name                = Column(Text, nullable=False)
    melee_tournament_id = Column(Integer, nullable=False)
    picks_lock_at       = Column(DateTime(timezone=True), nullable=False)
    swiss_rounds        = Column(SmallInteger, nullable=False)
    cut_round           = Column(SmallInteger, nullable=False)
    draft_rounds        = Column(ARRAY(SmallInteger), nullable=False, server_default="{}")
    bracket_lock_at     = Column(DateTime(timezone=True), nullable=False)
    revealed_through_round = Column(SmallInteger, nullable=False, server_default="0")
    day_two_started_at  = Column(DateTime(timezone=True), nullable=True)
    top8_started_at     = Column(DateTime(timezone=True), nullable=True)
    synced_at           = Column(DateTime(timezone=True), nullable=True)


class FantasyPlayer(Base):
    __tablename__ = "fantasy_players"

    id             = Column(Integer, primary_key=True, autoincrement=True)
    event_code     = Column(Text, ForeignKey("fantasy_events.code", ondelete="CASCADE"), nullable=False)
    slug           = Column(Text, nullable=False)
    first_name     = Column(Text, nullable=False)
    last_name      = Column(Text, nullable=False)
    short_name     = Column(Text, nullable=True)
    country        = Column(Text, nullable=True)
    country_code   = Column(Text, nullable=True)
    sources        = Column(ARRAY(Text), nullable=False, server_default="{}")
    photo_url      = Column(Text, nullable=True)
    melee_username = Column(Text, nullable=True)
    deck_name      = Column(Text, nullable=True)
    decklist_id    = Column(Text, nullable=True)
    created_at     = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        UniqueConstraint("event_code", "slug"),
        UniqueConstraint("event_code", "id"),
        UniqueConstraint("event_code", "melee_username"),
    )


class FantasyResult(Base):
    __tablename__ = "fantasy_results"

    event_code       = Column(Text, nullable=False)
    round_number     = Column(SmallInteger, nullable=False)
    player_id        = Column(Integer, nullable=False)
    opponent_id      = Column(Integer, nullable=True)
    stage            = Column(Text, nullable=False)
    format           = Column(Text, nullable=False)
    result           = Column(Text, nullable=False)
    game_wins        = Column(SmallInteger, nullable=False, server_default="0")
    game_losses      = Column(SmallInteger, nullable=False, server_default="0")
    game_draws       = Column(SmallInteger, nullable=False, server_default="0")
    is_bye           = Column(Boolean, nullable=False, server_default="false")
    bracket_position = Column(Text, nullable=True)
    melee_match_guid = Column(Text, nullable=True)
    updated_at       = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("event_code", "round_number", "player_id"),
        ForeignKeyConstraint(
            ["event_code", "player_id"], ["fantasy_players.event_code", "fantasy_players.id"], ondelete="CASCADE",
        ),
        CheckConstraint("result IN ('W', 'L', 'D')", name="fantasy_result_valid"),
        CheckConstraint(
            "stage IN ('swiss', 'quarterfinal', 'semifinal', 'final')", name="fantasy_result_stage_valid",
        ),
        CheckConstraint("format IN ('draft', 'constructed')", name="fantasy_result_format_valid"),
        Index("ix_fantasy_results_player", "event_code", "player_id"),
    )


class FantasyRound(Base):
    __tablename__ = "fantasy_rounds"

    event_code   = Column(Text, ForeignKey("fantasy_events.code", ondelete="CASCADE"), primary_key=True)
    round_number = Column(SmallInteger, primary_key=True)
    completed_at = Column(DateTime(timezone=True), nullable=False)


class FantasyPick(Base):
    __tablename__ = "fantasy_picks"

    user_id    = Column(UUID(as_uuid=True), nullable=False)
    event_code = Column(Text, nullable=False)
    slot       = Column(Text, nullable=False)
    from_round = Column(SmallInteger, nullable=False, server_default="1")
    player_id  = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "event_code", "slot", "from_round"),
        ForeignKeyConstraint(
            ["event_code", "player_id"], ["fantasy_players.event_code", "fantasy_players.id"], ondelete="CASCADE",
        ),
        CheckConstraint(
            "slot IN ('captain', 'drafter', 'constructed', 'player')", name="fantasy_pick_slot_valid",
        ),
        CheckConstraint("from_round >= 1", name="fantasy_pick_from_round_valid"),
    )


class FantasyBracketPick(Base):
    __tablename__ = "fantasy_bracket_picks"

    user_id    = Column(UUID(as_uuid=True), nullable=False)
    event_code = Column(Text, nullable=False)
    position   = Column(Text, nullable=False)
    winner_id  = Column(Integer, nullable=False)
    games      = Column(Text)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "event_code", "position"),
        ForeignKeyConstraint(
            ["event_code", "winner_id"], ["fantasy_players.event_code", "fantasy_players.id"], ondelete="CASCADE",
        ),
        CheckConstraint(
            "position IN ('QF1', 'QF2', 'QF3', 'QF4', 'SF1', 'SF2', 'F')", name="fantasy_bracket_position_valid",
        ),
        CheckConstraint("games IN ('3-0', '3-1', '3-2')", name="fantasy_bracket_games_valid"),
    )


class FantasyMember(Base):
    __tablename__ = "fantasy_members"

    user_id    = Column(UUID(as_uuid=True), primary_key=True)
    name       = Column(Text, nullable=False)
    avatar_url = Column(Text, nullable=True)


class TrackerDraftNote(Base):
    """Per-draft annotation for the private tracker. draft_event_id keys the id emitted by
    public_player_draft_events, which unions two base tables, so it carries no foreign key.
    """
    __tablename__ = "tracker_draft_notes"

    user_id        = Column(UUID(as_uuid=True), nullable=False)
    draft_event_id = Column(Text, nullable=False)
    note           = Column(Text, nullable=True)
    deck_label     = Column(Text, nullable=True)
    rares          = Column(SmallInteger, nullable=True)
    mythics        = Column(SmallInteger, nullable=True)
    updated_at     = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "draft_event_id"),
    )


class TrackerMatchNote(Base):
    __tablename__ = "tracker_match_notes"

    user_id         = Column(UUID(as_uuid=True), nullable=False)
    draft_event_id  = Column(Text, nullable=False)
    match_number    = Column(SmallInteger, nullable=False)
    result          = Column(Text, nullable=True)
    opponent_colors = Column(Text, nullable=True)
    note            = Column(Text, nullable=True)
    updated_at      = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "draft_event_id", "match_number"),
        CheckConstraint("result IS NULL OR result IN ('W', 'L')", name="tracker_match_result_valid"),
    )


class TrackerSetEconomy(Base):
    """The pack inputs the spreadsheet's top block carried, one row per set"""
    __tablename__ = "tracker_set_economy"

    user_id             = Column(UUID(as_uuid=True), nullable=False)
    set_code            = Column(Text, nullable=False)
    packs_owned         = Column(SmallInteger, nullable=False, server_default="0")
    golden_packs        = Column(SmallInteger, nullable=False, server_default="0")
    mastery_level       = Column(SmallInteger, nullable=False, server_default="0")
    ranked_season_packs = Column(SmallInteger, nullable=False, server_default="0")
    pass_unlocked       = Column(Boolean, nullable=False, server_default="false")
    updated_at          = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "set_code"),
    )


class DailySealedPool(Base):
    __tablename__ = "daily_sealed_pools"

    day            = Column(Date, primary_key=True)
    set_code       = Column(Text, nullable=False)
    draft_event_id = Column(String, nullable=False, unique=True)
    player_id      = Column(String, nullable=False)
    format         = Column(Text, nullable=False)
    cards          = Column(JSONB, nullable=False)
    original_main  = Column(ARRAY(SmallInteger), nullable=False, server_default="{}")
    original_basics = Column(JSONB, nullable=True)
    colors         = Column(Text, nullable=True)
    wins           = Column(SmallInteger, nullable=False)
    losses         = Column(SmallInteger, nullable=False)
    created_at     = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class DailySealedBuild(Base):
    __tablename__ = "daily_sealed_builds"

    user_id    = Column(UUID(as_uuid=True), nullable=False)
    day        = Column(Date, ForeignKey("daily_sealed_pools.day", ondelete="CASCADE"), nullable=False)
    main       = Column(ARRAY(SmallInteger), nullable=False)
    basics     = Column(JSONB, nullable=False)
    colors     = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "day"),
    )


class DailySealedBuilder(Base):
    __tablename__ = "daily_sealed_builders"

    user_id = Column(UUID(as_uuid=True), primary_key=True)
    name    = Column(Text, nullable=False)


class DailySealedVote(Base):
    __tablename__ = "daily_sealed_votes"

    user_id    = Column(UUID(as_uuid=True), nullable=False)
    day        = Column(Date, ForeignKey("daily_sealed_pools.day", ondelete="CASCADE"), nullable=False)
    build_key  = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "day"),
    )


class SetPollYear(Base):
    __tablename__ = "set_poll_years"

    year       = Column(SmallInteger, primary_key=True)
    set_codes  = Column(ARRAY(Text), nullable=False)
    opens_at   = Column(DateTime(timezone=True), nullable=False)
    closes_at  = Column(DateTime(timezone=True), nullable=False)
    min_voters = Column(SmallInteger, nullable=False)


class SetPollBallot(Base):
    __tablename__ = "set_poll_ballots"

    user_id    = Column(UUID(as_uuid=True), nullable=False)
    year       = Column(SmallInteger, ForeignKey("set_poll_years.year", ondelete="CASCADE"), nullable=False)
    set_code   = Column(Text, nullable=False)
    score      = Column(SmallInteger, nullable=False)
    position   = Column(SmallInteger, nullable=False, server_default="0")
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "year", "set_code"),
    )


class SetTier(Base):
    __tablename__ = "set_tiers"

    user_id    = Column(UUID(as_uuid=True), nullable=False)
    set_code   = Column(Text, nullable=False)
    score      = Column(SmallInteger, nullable=False)
    position   = Column(SmallInteger, nullable=False, server_default="0")
    step       = Column(SmallInteger, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "set_code"),
        CheckConstraint("score IN (10, 8, 6, 4, 2, 1, 0)", name="set_tiers_score"),
        CheckConstraint("step IN (1, 0, -1)", name="set_tiers_step"),
        CheckConstraint("set_code ~ '^[A-Z0-9]{3,5}$'", name="set_tiers_code"),
    )


class TrackerCollection(Base):
    __tablename__ = "tracker_collection"

    user_id    = Column(UUID(as_uuid=True), nullable=False)
    set_code   = Column(Text, nullable=False)
    card_name  = Column(Text, nullable=False)
    owned      = Column(SmallInteger, nullable=False, server_default="0")
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "set_code", "card_name"),
        CheckConstraint("owned BETWEEN 0 AND 4", name="tracker_collection_owned_range"),
    )


class TrackerCollectionSync(Base):
    __tablename__ = "tracker_collection_syncs"

    user_id     = Column(UUID(as_uuid=True), primary_key=True)
    synced_at   = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    cards_owned = Column(Integer, nullable=False)
    gold        = Column(Integer, nullable=False)
    gems        = Column(Integer, nullable=False)
    vault_progress = Column(Float, nullable=False)
    wildcards   = Column(JSONB, nullable=False)
    arena_build = Column(Text, nullable=False)
    sets        = Column(JSONB, nullable=False)


class TrackerSyncKey(Base):
    __tablename__ = "tracker_sync_keys"

    user_id      = Column(UUID(as_uuid=True), primary_key=True)
    key_hash     = Column(Text, nullable=False, unique=True)
    created_at   = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    last_used_at = Column(DateTime(timezone=True), nullable=True)


class Player(Base):
    __tablename__ = "players"

    id                   = Column(String, primary_key=True, default=lambda: str(uuid4()))
    # URL-safe handle derived from display_name at /join, frozen post-creation.
    # Used by the frontend for /player/{slug} routing
    slug                 = Column(String, unique=True, nullable=False)
    discord_id           = Column(String, unique=True, nullable=False)
    discord_username     = Column(String, nullable=True)
    display_name         = Column(String, nullable=False)
    arena_name           = Column(String, nullable=True)
    arena_aliases        = Column(ARRAY(String), nullable=False, server_default="{}")
    # Discord avatar hash (the asset key, not the full URL). The leaderboard
    # view computes the CDN URL server-side so discord_id never leaves the DB
    avatar_hash          = Column(String, nullable=True)
    seventeenlands_token = Column(String, nullable=True)
    active               = Column(Boolean, nullable=False, default=True)
    joined_at            = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at           = Column(DateTime(timezone=True), nullable=False, server_default=func.now(),
                                  onupdate=func.now())
    token_invalid        = Column(Boolean, nullable=False, default=False)
    leaderboard_opt_in   = Column(Boolean, nullable=False, default=True)
    dm_draft_link        = Column(Boolean, nullable=False, server_default="true", default=True)
    format_interests     = Column(ARRAY(String), nullable=False, server_default="{}")
    flashback_ranking    = Column(ARRAY(String), nullable=False, server_default="{}")
    cube_choices         = Column(ARRAY(String), nullable=False, server_default="{}")
    declined_pod_roles   = Column(ARRAY(String), nullable=False, server_default="{}")
    # Null until their first pod finalizes with a record; the one read behind every new-drafter marker
    first_pod_at         = Column(DateTime(timezone=True), nullable=True)

    stats = relationship(
        "PlayerStats",
        back_populates="player",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class MagicSet(Base):
    __tablename__ = "sets"

    id         = Column(String, primary_key=True, default=lambda: str(uuid4()))
    code       = Column(String, unique=True, nullable=False)
    name       = Column(String, nullable=False)
    start_date = Column(Date, nullable=False)
    end_date   = Column(Date, nullable=True)
    last_refreshed_at = Column(DateTime(timezone=True), nullable=True)

    stats = relationship("PlayerStats", back_populates="set")


class CubeSeasonWindow(Base):
    """One declared cube run, seeded from ``cube_variants.json`` so SQL can join it.

    The cube views need the run's dates in the database; the registry is the source of truth and
    ``seed_cube_seasons`` copies it here. Both dates are inclusive.
    """
    __tablename__ = "cube_seasons"

    id         = Column(String, primary_key=True, default=lambda: str(uuid4()))
    variant    = Column(String, nullable=False)
    set_code   = Column(String, nullable=False)
    start_date = Column(Date, nullable=False)
    end_date   = Column(Date, nullable=False)

    __table_args__ = (
        UniqueConstraint("variant", "set_code", name="uq_cube_season_per_variant"),
        Index("ix_cube_seasons_variant_dates", "variant", "start_date", "end_date"),
    )


class PlayerStats(Base):
    __tablename__ = "player_stats"

    id              = Column(String, primary_key=True, default=lambda: str(uuid4()))
    player_id       = Column(String, ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    set_id          = Column(String, ForeignKey("sets.id"), nullable=False)
    format          = Column(String, nullable=False)
    # Raw 17lands expansion code (e.g. "ECL", "Y26ECL"). Multiple expansions
    # roll up under one set for the leaderboard but stay separable for player
    # detail views
    expansion       = Column(String, nullable=False)
    events          = Column(Integer, nullable=False, default=0)
    games_played    = Column(Integer, nullable=False, default=0)
    wins            = Column(Integer, nullable=False, default=0)
    losses          = Column(Integer, nullable=False, default=0)
    trophies        = Column(Integer, nullable=False, default=0)
    # Trophies counted by what the end-of-event rank was worth; equal to trophies
    # outside the groups that carry rank weights
    weighted_trophies = Column(Float, nullable=False, server_default="0", default=0)
    last_fetched_at = Column(DateTime(timezone=True), nullable=True)

    player = relationship("Player", back_populates="stats")
    set    = relationship("MagicSet", back_populates="stats")

    __table_args__ = (
        UniqueConstraint(
            "player_id", "set_id", "format", "expansion",
            name="uq_player_set_format_expansion",
        ),
    )


class LeaderboardMessage(Base):
    """Tracks every bot-posted leaderboard embed per (channel, set).

    Multiple rows per (channel, set) are allowed: a pinned message stays
    tracked alongside any newer bottom-fresh post. /leaderboard deletes the unpinned prior posts and leaves
    pinned ones alone.
    """
    __tablename__ = "leaderboard_messages"

    id               = Column(String, primary_key=True, default=lambda: str(uuid4()))
    channel_id       = Column(String, nullable=False)
    set_id           = Column(String, ForeignKey("sets.id"), nullable=False)
    message_id       = Column(String, nullable=False)
    # Filter applied at post-time. NULL = unfiltered (overall); 'format' or 'color'
    # → filter_value holds the queue label or archetype code respectively.
    filter_type      = Column(String, nullable=True)
    filter_value     = Column(String, nullable=True)
    last_rendered_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())


class DraftEvent(Base):
    """One row per individual 17lands draft event for a player.

    Captured per event (not aggregated) so future features — favorite deck by
    color, trophy streaks, mythic-rank leaderboards, ALCQ tracking — can derive
    everything from per-event data. The DB is derived state; 17lands stays the
    source of truth, and refresh re-fetches every few hours to stay current.
    """
    __tablename__ = "draft_events"

    id                      = Column(String, primary_key=True, default=lambda: str(uuid4()))
    player_id               = Column(String, ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    # Nullable so drafts in not-yet-registered sets can persist; claimed when /add-set adds the parent set
    set_id                  = Column(String, ForeignKey("sets.id"), nullable=True)
    # 17lands' own event ID — upsert key so re-fetches stay idempotent
    seventeenlands_event_id = Column(String, nullable=False)

    format     = Column(String, nullable=False)
    expansion  = Column(String, nullable=False)

    wins       = Column(Integer, nullable=False)
    losses     = Column(Integer, nullable=False)
    is_trophy  = Column(Boolean, nullable=False)

    # 17lands case-encodes splash: uppercase = main color, lowercase = splash
    # (e.g. "WBg" = WB main with green splash). Null for sealed / unfinished events
    colors     = Column(String, nullable=True)
    start_rank = Column(String, nullable=True)
    end_rank   = Column(String, nullable=True)
    account_id = Column(Integer, ForeignKey("player_accounts.id", ondelete="SET NULL"), nullable=True)

    # Objective 17lands detail, fetched once because a finished draft never changes.
    # deck_cards holds {"maindeck": [{name, rarity}], "sideboard": [...]}; match_results holds
    # one entry per match with its result, opponent colors and per-game play/draw
    pool_rares    = Column(Integer, nullable=True)
    pool_mythics  = Column(Integer, nullable=True)
    deck_cards    = Column(JSONB, nullable=True)
    match_results = Column(JSONB, nullable=True)
    detail_checked_at = Column(DateTime(timezone=True), nullable=True)

    started_at  = Column(DateTime(timezone=True), nullable=True)
    finished_at = Column(DateTime(timezone=True), nullable=True)

    fetched_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        UniqueConstraint("player_id", "seventeenlands_event_id",
                         name="uq_draft_event_per_player"),
        # Postgres does not index a foreign key on its own, so every per-set read scanned the
        # whole log to find the rows one set's filter wanted
        Index("ix_draft_events_set_id", "set_id"),
        # Matches public_recent_trophies, which filters to trophies then sorts on finish time, so
        # the feed reads in order instead of sorting every trophy in the log
        Index("ix_draft_events_trophy_feed", "set_id", text("finished_at DESC NULLS LAST"),
              postgresql_where=text("is_trophy")),
        # one player's whole history newest-first for the lifetime event stream
        Index("ix_draft_events_player_recent", "player_id",
              text("finished_at DESC NULLS LAST"), "id"),
    )


class PlayerAccount(Base):
    """One MTGA account seen under a player's 17lands token.

    A single token can hold several accounts, so ``DraftEvent.account_id`` points here to keep
    per-account stats (the climb award) from stitching a low rank on one account to Mythic on
    another. Integer PK rather than the usual UUID so the per-row foreign key stays compact.
    """
    __tablename__ = "player_accounts"

    id        = Column(Integer, primary_key=True, autoincrement=True)
    player_id = Column(String, ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    name      = Column(String, nullable=False)

    __table_args__ = (
        UniqueConstraint("player_id", "name", name="uq_player_account"),
    )


class PodDraftEvent(Base):
    __tablename__ = "pod_draft_events"

    id                  = Column(String, primary_key=True, default=lambda: str(uuid4()))
    event_date          = Column(Date, nullable=False)
    event_time          = Column(DateTime(timezone=True), nullable=False)
    set_id              = Column(String, ForeignKey("sets.id"), nullable=True)
    set_code            = Column(String, nullable=False)
    format_label        = Column(String, nullable=True)
    name                = Column(String, nullable=False)
    description         = Column(String, nullable=True)
    draftmancer_session = Column(String, nullable=False)
    discord_thread_id   = Column(String, nullable=False)
    socket_status       = Column(String, nullable=False)
    kind                = Column(String, nullable=False, server_default="tournament")
    pairing_mode        = Column(String, nullable=False, server_default="bracket")
    seating_mode        = Column(String, nullable=False, server_default="random")
    current_round       = Column(Integer, nullable=True)
    team_a_thread_id    = Column(String, nullable=True)
    team_b_thread_id    = Column(String, nullable=True)
    draft_log_gz        = Column(LargeBinary, nullable=True)
    draft_log           = Column(JSONB, nullable=True)
    discord_scheduled_event_id = Column(String, nullable=True)
    card_channel_id     = Column(String, nullable=True)
    card_message_id     = Column(String, nullable=True)
    created_at          = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    finalized_at        = Column(DateTime(timezone=True), nullable=True)
    championship_posted_at = Column(DateTime(timezone=True), nullable=True)
    closed_decklist     = Column(Boolean, nullable=False, server_default=text("false"))
    vod_url             = Column(String, nullable=True)
    settings            = Column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))

    participants = relationship(
        "PodDraftParticipant",
        back_populates="event",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    matches = relationship(
        "PodDraftMatch",
        back_populates="event",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class PodDraftParticipant(Base):
    __tablename__ = "pod_draft_participants"

    id               = Column(String, primary_key=True, default=lambda: str(uuid4()))
    event_id         = Column(String, ForeignKey("pod_draft_events.id", ondelete="CASCADE"), nullable=False)
    # Null for guests not yet registered; populated retroactively by /join or /link-arena
    player_id        = Column(String, ForeignKey("players.id"), nullable=True)
    display_name     = Column(String, nullable=False)
    draftmancer_name = Column(String, nullable=True)
    seat_index          = Column(Integer, nullable=True)
    team                = Column(String, nullable=True)
    placement           = Column(Integer, nullable=True)
    record              = Column(String, nullable=True)
    eliminated_round    = Column(Integer, nullable=True)
    dropped_round       = Column(Integer, nullable=True)
    deck_colors             = Column(String, nullable=True)
    deck_screenshot_url     = Column(String, nullable=True)
    deck_screenshot_caption = Column(String, nullable=True)

    event  = relationship("PodDraftEvent", back_populates="participants")
    player = relationship("Player")

    __table_args__ = (
        Index(
            "uq_pod_participant_event_player",
            "event_id", "player_id",
            unique=True,
            postgresql_where=text("player_id IS NOT NULL"),
        ),
        # The partial index above cannot serve a plain event_id lookup
        Index("ix_pod_draft_participants_event", "event_id"),
    )


class PodDraftMatch(Base):
    __tablename__ = "pod_draft_matches"

    id             = Column(String, primary_key=True, default=lambda: str(uuid4()))
    event_id       = Column(String, ForeignKey("pod_draft_events.id", ondelete="CASCADE"), nullable=False)
    round          = Column(Integer, nullable=False)
    pairing_index  = Column(Integer, nullable=False, default=0)
    player_a_name  = Column(String, nullable=False)
    player_b_name  = Column(String, nullable=False)
    winner_name    = Column(String, nullable=True)
    score          = Column(String, nullable=True)
    reported_at    = Column(DateTime(timezone=True), nullable=True)

    event = relationship("PodDraftEvent", back_populates="matches")

    __table_args__ = (
        Index("ix_pod_draft_matches_event", "event_id"),
    )


class PodDraftDmMessage(Base):
    __tablename__ = "pod_draft_dm_messages"

    id             = Column(String, primary_key=True, default=lambda: str(uuid4()))
    event_id       = Column(String, ForeignKey("pod_draft_events.id", ondelete="CASCADE"), nullable=False)
    participant_id = Column(String, ForeignKey("pod_draft_participants.id", ondelete="CASCADE"), nullable=False)
    kind           = Column(String, nullable=False)
    round_num      = Column(Integer, nullable=True)
    match_id       = Column(String, ForeignKey("pod_draft_matches.id", ondelete="CASCADE"), nullable=True)
    dm_channel_id  = Column(String, nullable=False)
    dm_message_id  = Column(String, nullable=False)
    created_at     = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        UniqueConstraint("participant_id", "kind", "round_num", name="uq_pod_dm_msg_participant_kind_round"),
        Index("ix_pod_dm_msg_match_kind", "match_id", "kind"),
        Index("ix_pod_dm_msg_event", "event_id"),
    )


class PodDraftReplay(Base):
    __tablename__ = "pod_draft_replays"

    id             = Column(String, primary_key=True, default=lambda: str(uuid4()))
    event_id       = Column(String, ForeignKey("pod_draft_events.id", ondelete="CASCADE"), nullable=False)
    player_id      = Column(String, ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    game_id        = Column(String, nullable=False)
    link           = Column(String, nullable=False)
    game_time      = Column(DateTime(timezone=True), nullable=False)
    won            = Column(Boolean, nullable=False)
    turns          = Column(Integer, nullable=True)
    on_play        = Column(Boolean, nullable=True)
    inferred_round = Column(Integer, nullable=True)

    __table_args__ = (
        UniqueConstraint("event_id", "player_id", "game_id", name="uq_pod_draft_replay_event_player_game"),
        Index("ix_pod_draft_replays_event_player", "event_id", "player_id"),
        Index("ix_pod_draft_replays_event_time", "event_id", "game_time"),
    )


class PodCardStat(Base):
    __tablename__ = "pod_card_stats"

    event_id      = Column(String, ForeignKey("pod_draft_events.id", ondelete="CASCADE"), primary_key=True)
    card_index    = Column(Integer, primary_key=True)
    card_name     = Column(String, nullable=False)
    set_code      = Column(String, nullable=False)
    card_set      = Column(String, nullable=True)
    colors        = Column(String, nullable=True)
    rarity        = Column(String, nullable=True)
    cmc           = Column(Float, nullable=True)
    type_line     = Column(String, nullable=True)
    seat          = Column(Integer, nullable=True)
    pick_num      = Column(Integer, nullable=True)
    maindecked    = Column(Boolean, nullable=False, server_default=text("false"))
    seen_count    = Column(Integer, nullable=False)
    last_seen_sum = Column(Integer, nullable=False)
    saw_count     = Column(Integer, nullable=False)

    __table_args__ = (
        Index("ix_pod_card_stats_set", "set_code"),
        Index("ix_pod_card_stats_set_card", "set_code", "card_name"),
    )


class PodChampionshipSeed(Base):
    """Frozen leaderboard standings for a Set Championship, snapshotted at the deadline its invites went out
    on so seeds lock in. One row per ranked player on the whole board; the seat cut, the invite waves, and
    round-1 seeding read off these rows, and every figure a seeding table prints comes from here too, so a
    frozen rank is never shown beside a score or a trophy count from a later day.

    `wildcard` marks the pod-season seat, which keeps its board rank and is seated inside the cut."""

    __tablename__ = "pod_championship_seeds"

    id           = Column(String, primary_key=True, default=lambda: str(uuid4()))
    event_id     = Column(String, ForeignKey("pod_draft_events.id", ondelete="CASCADE"), nullable=False)
    player_id    = Column(String, ForeignKey("players.id"), nullable=True)
    discord_id   = Column(String, nullable=True)
    display_name = Column(String, nullable=False)
    rank         = Column(Integer, nullable=False)
    score        = Column(Float, nullable=False)
    trophies     = Column(Integer, nullable=True)
    wildcard     = Column(Boolean, nullable=False, server_default=text("false"))
    created_at   = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    event  = relationship("PodDraftEvent")
    player = relationship("Player")

    __table_args__ = (
        UniqueConstraint("event_id", "rank", name="uq_pod_championship_seed_event_rank"),
        Index("ix_pod_championship_seeds_event", "event_id"),
    )


class PodSignal(Base):
    """Interest-gathering surface for an on-demand pod: a daily-poll slot or a /pod-queue.

    A daily poll is one row per slot sharing the launcher's message_id so each slot fires and expires on
    its own; a queue is one row (bucket 'queue'). Fires once member count reaches the threshold while
    status is 'open'; event_id then links the pod it created so the sesh-less lobby-open reads the roster
    back off the signal. DB-backed so a restart re-arms everything.

    A launcher column that has rolled to the next day carries a second row of the same bucket on the same
    message, so signal_date is part of the message uniqueness; the next morning's post rebinds those rows
    to its own message_id.
    """
    __tablename__ = "pod_signals"

    id               = Column(String, primary_key=True, default=lambda: str(uuid4()))
    kind             = Column(String, nullable=False)
    bucket           = Column(String, nullable=False)
    guild_id         = Column(String, nullable=False)
    channel_id       = Column(String, nullable=False)
    message_id       = Column(String, nullable=False)
    thread_message_id = Column(String, nullable=True)
    confirm_card_message_id = Column(String, nullable=True)
    discussion_thread_id = Column(String, nullable=True)
    signal_date      = Column(Date, nullable=False)
    slot_time        = Column(DateTime(timezone=True), nullable=True)
    status           = Column(String, nullable=False, server_default="open")
    set_code         = Column(String, nullable=True)
    pairing_mode     = Column(String, nullable=True)
    seating_mode     = Column(String, nullable=True)
    pick_timer       = Column(Integer, nullable=True)
    opened_by        = Column(String, nullable=True)
    notify_role      = Column(String, nullable=True)
    description      = Column(String, nullable=True)
    format_locked    = Column(Boolean, nullable=False, server_default=text("false"))
    event_id         = Column(String, ForeignKey("pod_draft_events.id", ondelete="SET NULL"), nullable=True)
    created_at       = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    last_activity_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    one_more_pinged_at = Column(DateTime(timezone=True), nullable=True)
    last_call_pinged_at = Column(DateTime(timezone=True), nullable=True)

    members = relationship(
        "PodSignalMember",
        back_populates="signal",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    __table_args__ = (
        UniqueConstraint("message_id", "bucket", "signal_date", name="uq_pod_signal_message_bucket_date"),
        Index("ix_pod_signals_status", "status"),
    )


class PodSignalMember(Base):
    __tablename__ = "pod_signal_members"

    id              = Column(String, primary_key=True, default=lambda: str(uuid4()))
    signal_id       = Column(String, ForeignKey("pod_signals.id", ondelete="CASCADE"), nullable=False)
    discord_user_id = Column(String, nullable=False)
    display_name    = Column(String, nullable=False)
    rsvp            = Column(String, nullable=False, server_default="yes")
    format_interest = Column(ARRAY(String), nullable=False, server_default="{}")
    created_at      = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    confirmed_at    = Column(DateTime(timezone=True), nullable=True)

    signal = relationship("PodSignal", back_populates="members")

    __table_args__ = (
        UniqueConstraint("signal_id", "discord_user_id", name="uq_pod_signal_member"),
    )


class PodScheduleSlot(Base):
    __tablename__ = "pod_schedule_slots"

    id         = Column(String, primary_key=True, default=lambda: str(uuid4()))
    day        = Column(Date, nullable=False)
    slot           = Column(String, nullable=False)
    formats    = Column(ARRAY(String), nullable=False, server_default="{}")
    source     = Column(String, nullable=False, server_default="auto")
    decided_by = Column(String, nullable=True)
    decided_at = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        UniqueConstraint("day", "slot", name="uq_pod_schedule_slot_day_slot"),
    )


class PodCalendarDay(Base):
    """The resolved pod format calendar the site renders, one row per day, rebuilt by the schedule tick from
    the same planned_on/championship logic that draws the Discord card. Entries are ordered display cells."""
    __tablename__ = "pod_calendar_days"

    day     = Column(Date, primary_key=True)
    entries = Column(JSONB, nullable=False, server_default="[]")
    band    = Column(String, nullable=True)


class PodFormatVote(Base):
    __tablename__ = "pod_format_votes"

    id              = Column(String, primary_key=True, default=lambda: str(uuid4()))
    player_id       = Column(String, ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    season_set_code = Column(String, nullable=False)
    format_code     = Column(String, nullable=False)
    voted_at        = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        UniqueConstraint("player_id", "season_set_code", "format_code", name="uq_pod_format_vote"),
        Index("ix_pod_format_votes_season", "season_set_code"),
    )


class SelfReportedEvent(Base):
    """A draft result a player posted in trophy-hype and logged to their profile via /trophy.

    Unverified self-report: showcase only, never scored. is_trophy marks whether the result was a
    trophy (a full run win) versus a non-trophy deck the player chose to log anyway; only trophies
    rank the MTGO flashback board. The source_url links back to the original public post for
    accountability. Unique per (player_id, source_message_id) so re-running /trophy on the same
    post updates rather than duplicates.
    """
    __tablename__ = "self_reported_events"

    id                = Column(String, primary_key=True, default=lambda: str(uuid4()))
    player_id         = Column(String, ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    # Nullable so a result in a not-yet-registered set still persists, mirroring draft_events
    set_id            = Column(String, ForeignKey("sets.id"), nullable=True)
    set_code          = Column(String, nullable=False)
    record            = Column(String, nullable=False)
    is_trophy         = Column(Boolean, nullable=False, server_default=text("true"))
    # WUBRG-normalized (uppercase main, lowercase splash); null when the player left it unknown
    colors            = Column(String, nullable=True)
    platform          = Column(String, nullable=False)
    # Player-declared draft format; nullable so rows logged before the field existed still persist
    format            = Column(String, nullable=True)
    # The player's original post text, kept as a memory to show alongside the deck on their profile
    caption           = Column(Text, nullable=True)
    # Discord CDN attachment URL (dim-stripped), refreshed browser-side via the message ref when its
    # signed expiry lapses — same treatment as pod deck screenshots
    screenshot_url    = Column(String, nullable=True)
    source_channel_id = Column(String, nullable=False)
    source_message_id = Column(String, nullable=False)
    source_url        = Column(String, nullable=False)
    reported_at       = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    player = relationship("Player")

    __table_args__ = (
        UniqueConstraint("player_id", "source_message_id", name="uq_self_event_player_message"),
    )


class Punt(Base):
    __tablename__ = "punts"

    id                = Column(String, primary_key=True, default=lambda: str(uuid4()))
    player_id         = Column(String, ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    description       = Column(Text, nullable=True)
    image_url         = Column(String, nullable=True)
    source_channel_id = Column(String, nullable=False)
    source_message_id = Column(String, nullable=False, unique=True)
    created_at        = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    player = relationship("Player")


class Episode(Base):
    """One row per published piece of content — a podcast episode, a YouTube video, or both
    when a video matches its episode.

    Synced from the Libsyn RSS feed and the YouTube channel; ``category`` and ``set_code``
    come from the channel's curated playlists, falling back to title inference for podcast-only
    entries with no matching video. Derived state, rebuilt on each sync — the feeds stay the
    source of truth. ``playlists`` keeps the raw membership so a future manual override has
    something to correct against, and transcripts can land as a new column without reshaping.
    """
    __tablename__ = "episodes"

    id               = Column(String, primary_key=True, default=lambda: str(uuid4()))
    guid             = Column(String, nullable=False, unique=True)
    kind             = Column(String, nullable=False)
    number           = Column(Integer, nullable=True)

    title            = Column(String, nullable=False)
    link             = Column(String, nullable=False)
    summary          = Column(Text, nullable=True)
    image            = Column(String, nullable=True)
    published_at     = Column(DateTime(timezone=True), nullable=False)
    duration_seconds = Column(Integer, nullable=False, server_default="0")

    audio_url        = Column(String, nullable=True)
    youtube_id       = Column(String, nullable=True)

    category         = Column(String, nullable=False)
    set_code         = Column(String, nullable=True)
    set_name         = Column(String, nullable=True)
    set_released_at  = Column(Date, nullable=True)
    playlists        = Column(JSONB, nullable=True)

    synced_at        = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index("ix_episodes_published_at", "published_at"),
        Index("ix_episodes_set_code", "set_code"),
    )


class EpisodeTranscript(Base):
    __tablename__ = "episode_transcripts"

    youtube_id  = Column(String, primary_key=True)
    segments    = Column(JSONB, nullable=False)
    word_count  = Column(Integer, nullable=False, server_default="0")
    source      = Column(String, nullable=False, server_default="whisper-large-v3")
    generated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())


class TranscriptCardMention(Base):
    __tablename__ = "transcript_card_mentions"

    youtube_id     = Column(
        String, ForeignKey("episode_transcripts.youtube_id", ondelete="CASCADE"), primary_key=True,
    )
    segment_index  = Column(Integer, primary_key=True)
    card_name      = Column(String, primary_key=True)
    t              = Column(Integer, nullable=False)
    opens_subtopic = Column(Boolean, nullable=False)
