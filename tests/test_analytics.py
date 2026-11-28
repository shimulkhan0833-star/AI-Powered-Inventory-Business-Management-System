import os
import unittest
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app
from app.models import AnalyticsEvent, Business
from app.services.sessions import utc_now


class AnalyticsTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.sessions = sessionmaker(bind=self.engine)
        def override():
            with self.sessions() as db:
                yield db
        app.dependency_overrides[get_db] = override
        self.client = TestClient(app)
        self.token = "a" * 40
        self.env = patch.dict(os.environ, {"ANALYTICS_ADMIN_TOKEN": self.token, "GOOGLE_API_KEY": "test-key"})
        self.env.start()

    def tearDown(self):
        self.client.close()
        app.dependency_overrides.clear()
        self.engine.dispose()
        self.env.stop()

    def request(self, url, body, **kwargs):
        response = self.client.post(url, json=body, **kwargs)
        self.assertLess(response.status_code, 300, response.text)
        return response.json()

    def test_funnel_tracks_committed_events_and_rejects_retries_and_other_roles(self):
        self.assertEqual(self.client.get("/analytics/funnel", headers={"X-Analytics-Token": self.token}).status_code, 401)
        self.request("/auth/register", {"business_name": "Shop", "owner_name": "Owner", "email": "owner@example.com", "password": "password123"})
        login = {"business_name": "Shop", "email": "owner@example.com", "password": "password123", "role": "owner"}
        self.request("/auth/login", login)
        self.assertEqual(self.client.get("/analytics/funnel").status_code, 403)
        self.assertEqual(self.client.get("/analytics/funnel", headers={"X-Analytics-Token": "wrong"}).status_code, 403)
        product = self.request("/products", {"name": "Rice", "selling_price": "100", "opening_stock": 5})
        customer = self.request("/customers", {"name": "Buyer"})
        self.request("/purchases", {"items": [{"product_id": product["product_id"], "quantity": 1, "unit_price": "80"}]}, headers={"Idempotency-Key": str(uuid4())})
        body = {"customer_id": customer["customer_id"], "items": [{"product_id": product["product_id"], "quantity": 1}], "initial_payment": "0"}
        key = str(uuid4())
        invoice = self.request("/sales", body, headers={"Idempotency-Key": key})
        self.request("/sales", body, headers={"Idempotency-Key": key})
        self.request(f"/sales/{invoice['invoice_id']}/payments", {"amount": "10"}, headers={"Idempotency-Key": str(uuid4())})
        with patch("app.routes.purchases.extract_memo") as extract:
            from app.schemas.purchase import MemoDraft
            extract.return_value = MemoDraft()
            self.assertEqual(self.client.post("/purchases/memo-draft", files={"file": ("memo.png", b"\x89PNG\r\n\x1a\nimage", "image/png")}).status_code, 200)
        with self.sessions() as db:
            events = db.scalars(select(AnalyticsEvent).order_by(AnalyticsEvent.analytics_event_id)).all()
            self.assertEqual({event.event_name for event in events}, {"business_registered", "product_created", "customer_created", "purchase_recorded", "sale_completed", "payment_recorded", "memo_draft_ready"})
            self.assertEqual(sum(event.event_name == "sale_completed" for event in events), 1)
            for event in events:
                event.created_at = utc_now() - timedelta(days=4) + timedelta(seconds=event.analytics_event_id)
            db.commit()
        report = self.client.get("/analytics/funnel", headers={"X-Analytics-Token": self.token})
        self.assertEqual(report.status_code, 200)
        self.assertEqual(report.json()["funnel"], {"registered": 1, "product_added": 1, "first_sale": 1})
        self.assertNotIn("Buyer", report.text)
        self.assertEqual(report.headers["cache-control"], "no-store")
        self.request("/employees", {"name": "Staff", "email": "staff@example.com", "password": "password123"})
        self.request("/auth/login", {**login, "email": "staff@example.com", "role": "salesperson"})
        self.assertEqual(self.client.get("/analytics/funnel", headers={"X-Analytics-Token": self.token}).status_code, 403)
        with self.sessions() as db:
            db.get(Business, 1).is_demo = True
            db.commit()
        self.request("/auth/login", login)
        report = self.client.get("/analytics/funnel", headers={"X-Analytics-Token": self.token}).json()
        self.assertEqual(report["funnel"]["registered"], 0)
        self.assertEqual(report["events"]["sale_completed"], 0)

    def test_funnel_only_counts_mature_registrations(self):
        self.request("/auth/register", {"business_name": "New shop", "owner_name": "Owner", "email": "new@example.com", "password": "password123"})
        self.request("/auth/login", {"business_name": "New shop", "email": "new@example.com", "password": "password123", "role": "owner"})
        report = self.client.get("/analytics/funnel", headers={"X-Analytics-Token": self.token}).json()
        self.assertEqual(report["events"]["business_registered"], 1)
        self.assertEqual(report["funnel"]["registered"], 0)
