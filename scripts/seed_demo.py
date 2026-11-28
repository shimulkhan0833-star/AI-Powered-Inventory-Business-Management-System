"""Create one isolated demo business without changing existing businesses.

Set the four DEMO_* credential variables and ALLOW_DEMO_SEED=1 before running.
"""
import os
from decimal import Decimal
from uuid import uuid4

from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.database import get_engine
from app.models import Business, Customer, Payment, Product, SalesInvoice, SalesInvoiceItem, StockMovement, User
from app.services.analytics import track_event
from app.services.sessions import utc_now


class DemoCredentials(BaseModel):
    owner_email: EmailStr
    owner_password: str = Field(min_length=8, max_length=128, repr=False)
    salesperson_email: EmailStr
    salesperson_password: str = Field(min_length=8, max_length=128, repr=False)


def seed_demo(db: Session, credentials: DemoCredentials, business_name: str = "Oleyn Demo Shop") -> int:
    owner_email = str(credentials.owner_email).lower()
    salesperson_email = str(credentials.salesperson_email).lower()
    if owner_email == salesperson_email:
        raise ValueError("Owner and salesperson emails must be different")
    if db.scalar(select(User.user_id).where(User.email.in_([owner_email, salesperson_email]))) is not None:
        raise ValueError("A demo email is already in use; no accounts were changed")
    if db.scalar(select(Business.business_id).where(Business.name == business_name, Business.is_demo.is_(True))) is not None:
        raise ValueError("That demo business already exists; no accounts were changed")
    try:
        business = Business(name=business_name, is_demo=True)
        db.add(business)
        db.flush()
        owner = User(business_id=business.business_id, name="Demo Owner", email=owner_email,
                     password_hash=hash_password(credentials.owner_password), role="owner")
        staff = User(business_id=business.business_id, name="Demo Salesperson", email=salesperson_email,
                     password_hash=hash_password(credentials.salesperson_password), role="salesperson")
        customer = Customer(business_id=business.business_id, name="Demo Customer", phone="01700000000")
        db.add_all([owner, staff, customer])
        db.flush()
        track_event(db, business.business_id, owner.user_id, "business_registered")
        track_event(db, business.business_id, owner.user_id, "customer_created")
        products = []
        for name, sku, price, cost, opening in (("Rice 5 kg", "DEMO-RICE", "500.00", "400.00", 20),
                                                  ("Sugar 1 kg", "DEMO-SUGAR", "150.00", "120.00", 12),
                                                  ("Salt 1 kg", "DEMO-SALT", "50.00", "40.00", 8)):
            product = Product(business_id=business.business_id, name=name, sku=sku,
                              selling_price=Decimal(price), purchase_cost=Decimal(cost), stock_quantity=opening)
            db.add(product)
            db.flush()
            db.add(StockMovement(business_id=business.business_id, product_id=product.product_id,
                                 user_id=owner.user_id, quantity_change=opening, movement_type="opening", reason="Demo opening stock"))
            track_event(db, business.business_id, owner.user_id, "product_created")
            products.append(product)
        rice = products[0]
        invoice = SalesInvoice(business_id=business.business_id, customer_id=customer.customer_id,
                               user_id=staff.user_id, business_name=business.name, customer_name=customer.name,
                               salesperson_name=staff.name, total=Decimal("500.00"), paid_amount=Decimal("100.00"),
                               idempotency_key=str(uuid4()), request_hash="demo-seed", created_at=utc_now())
        db.add(invoice)
        db.flush()
        rice.stock_quantity -= 1
        db.add(SalesInvoiceItem(business_id=business.business_id, invoice_id=invoice.invoice_id,
                                product_id=rice.product_id, product_name=rice.name, sku=rice.sku,
                                quantity=1, unit_price=Decimal("500.00")))
        db.add(StockMovement(business_id=business.business_id, product_id=rice.product_id, user_id=staff.user_id,
                             invoice_id=invoice.invoice_id, quantity_change=-1, movement_type="sale",
                             reason=f"Sale #{invoice.invoice_id}", created_at=utc_now()))
        db.add(Payment(business_id=business.business_id, invoice_id=invoice.invoice_id, user_id=staff.user_id,
                       amount=Decimal("100.00"), created_at=utc_now()))
        track_event(db, business.business_id, staff.user_id, "sale_completed")
        db.commit()
        return business.business_id
    except Exception:
        db.rollback()
        raise


def main() -> None:
    if os.getenv("ALLOW_DEMO_SEED") != "1":
        raise SystemExit("Set ALLOW_DEMO_SEED=1 to create the separate demo business.")
    try:
        credentials = DemoCredentials(owner_email=os.getenv("DEMO_OWNER_EMAIL", ""),
                                      owner_password=os.getenv("DEMO_OWNER_PASSWORD", ""),
                                      salesperson_email=os.getenv("DEMO_SALESPERSON_EMAIL", ""),
                                      salesperson_password=os.getenv("DEMO_SALESPERSON_PASSWORD", ""))
    except ValueError:
        raise SystemExit("Provide valid distinct demo emails and passwords of 8–128 characters in DEMO_* environment variables.") from None
    with Session(get_engine()) as db:
        try:
            seed_demo(db, credentials, os.getenv("DEMO_BUSINESS_NAME", "Oleyn Demo Shop"))
        except ValueError as exc:
            raise SystemExit(str(exc)) from None
    print("Demo business created with sample products, a customer, an invoice, and a balance due.")


if __name__ == "__main__":
    main()
