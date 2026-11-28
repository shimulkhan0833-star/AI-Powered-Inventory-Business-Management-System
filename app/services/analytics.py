"""Minimal first-party product events; payloads never contain user content."""

from collections import Counter
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.analytics_event import AnalyticsEvent
from app.models.business import Business
from app.services.sessions import utc_now

EVENT_NAMES = ("business_registered", "product_created", "customer_created", "purchase_recorded",
               "sale_completed", "payment_recorded", "memo_draft_ready")


def track_event(db: Session, business_id: int, user_id: int, event_name: str) -> None:
    if event_name not in EVENT_NAMES:
        raise ValueError("Unknown analytics event")
    db.add(AnalyticsEvent(business_id=business_id, user_id=user_id, event_name=event_name, created_at=utc_now()))


def activation_report(db: Session) -> dict:
    events = db.scalars(select(AnalyticsEvent).join(Business, Business.business_id == AnalyticsEvent.business_id)
                        .where(Business.is_demo.is_(False))
                        .order_by(AnalyticsEvent.created_at, AnalyticsEvent.analytics_event_id)).all()
    counts = Counter(event.event_name for event in events)
    by_business = {}
    for event in events:
        by_business.setdefault(event.business_id, []).append(event)
    now = utc_now()
    registered = products = activated = 0
    for timeline in by_business.values():
        registration = next((event for event in timeline if event.event_name == "business_registered"), None)
        if registration is None or registration.created_at > now - timedelta(hours=72):
            continue
        registered += 1
        end = registration.created_at + timedelta(hours=72)
        product = next((event for event in timeline if event.event_name == "product_created" and registration.created_at <= event.created_at <= end), None)
        if product is None:
            continue
        products += 1
        if any(event.event_name == "sale_completed" and product.created_at <= event.created_at <= end for event in timeline):
            activated += 1
    return {"events": {name: counts[name] for name in EVENT_NAMES},
            "funnel": {"registered": registered, "product_added": products, "first_sale": activated},
            "definition": "Businesses registered at least 72 hours ago; product and first real sale within 72 hours, in order. Events are recorded from deployment onward."}
