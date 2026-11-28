import unittest
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app
from app.models import Business, Product, StockMovement
from app.services.analytics import activation_report
from scripts.seed_demo import DemoCredentials, seed_demo


class DemoSeedTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.sessions = sessionmaker(bind=self.engine)
        def override():
            with self.sessions() as db:
                yield db
        app.dependency_overrides[get_db] = override
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        app.dependency_overrides.clear()
        self.engine.dispose()

    def test_seed_creates_separate_usable_demo_and_excludes_analytics(self):
        credentials = DemoCredentials(owner_email="demo-owner@example.com", owner_password="owner-password",
                                      salesperson_email="demo-staff@example.com", salesperson_password="staff-password")
        with self.sessions() as db:
            business_id = seed_demo(db, credentials)
            self.assertTrue(db.get(Business, business_id).is_demo)
            self.assertEqual(db.scalar(select(func.count()).select_from(Product)), 3)
            self.assertEqual(db.scalar(select(func.sum(StockMovement.quantity_change)).where(StockMovement.business_id == business_id)), 39)
            self.assertEqual(activation_report(db)["events"]["sale_completed"], 0)
            with self.assertRaises(ValueError):
                seed_demo(db, credentials)
            self.assertEqual(db.scalar(select(func.count()).select_from(Business)), 1)
        for role, email, password in (("owner", credentials.owner_email, credentials.owner_password),
                                      ("salesperson", credentials.salesperson_email, credentials.salesperson_password)):
            response = self.client.post("/auth/login", json={"business_name": "Oleyn Demo Shop", "role": role,
                                                            "email": str(email), "password": password})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(self.client.get("/products").json()), 3)
            self.assertEqual(Decimal(self.client.get("/customers").json()[0]["due"]), Decimal("400"))
            self.assertEqual(self.client.get("/purchases").status_code, 200 if role == "owner" else 403)
