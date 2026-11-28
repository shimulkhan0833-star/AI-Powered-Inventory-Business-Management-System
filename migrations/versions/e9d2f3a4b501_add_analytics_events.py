"""Add privacy-minimized product analytics events.

Revision ID: e9d2f3a4b501
Revises: c8f9a2b4d610
"""
from alembic import op
import sqlalchemy as sa

revision = "e9d2f3a4b501"
down_revision = "c8f9a2b4d610"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("businesses", sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table("analytics_events",
        sa.Column("analytics_event_id", sa.Integer(), primary_key=True),
        sa.Column("business_id", sa.Integer(), sa.ForeignKey("businesses.business_id"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.user_id"), nullable=False),
        sa.Column("event_name", sa.String(40), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False))
    op.create_index("ix_analytics_event_business_time", "analytics_events", ["business_id", "created_at"])


def downgrade():
    op.drop_index("ix_analytics_event_business_time", table_name="analytics_events")
    op.drop_table("analytics_events")
    op.drop_column("businesses", "is_demo")
