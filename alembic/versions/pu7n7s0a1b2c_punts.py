"""punts table for !punt, private to the bot with row level security and no anon or authenticated grants

Revision ID: pu7n7s0a1b2c
Revises: p0dsc0r3pts1
Create Date: 2026-12-06
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "pu7n7s0a1b2c"
down_revision: Union[str, None] = "p0dsc0r3pts1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "punts",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("player_id", sa.String(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("image_url", sa.String(), nullable=True),
        sa.Column("source_channel_id", sa.String(), nullable=False),
        sa.Column("source_message_id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["player_id"], ["players.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("source_message_id"),
    )
    op.create_index(op.f("ix_punts_player_id"), "punts", ["player_id"], unique=False)
    op.execute("ALTER TABLE punts ENABLE ROW LEVEL SECURITY;")
    op.execute("""
        DO $$
        BEGIN
            IF to_regrole('anon') IS NOT NULL THEN
                REVOKE ALL ON punts FROM anon;
            END IF;
            IF to_regrole('authenticated') IS NOT NULL THEN
                REVOKE ALL ON punts FROM authenticated;
            END IF;
        END
        $$;
    """)


def downgrade() -> None:
    op.drop_index(op.f("ix_punts_player_id"), table_name="punts")
    op.drop_table("punts")
