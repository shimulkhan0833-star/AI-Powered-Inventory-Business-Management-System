# Oleyn Stock

A multi-tenant inventory and business management application for small businesses.
The MVP is being developed in small, testable steps.

## Requirements

- Python 3.10 or later
- MySQL with an existing `oleyn_stock` database

## Run locally

From PowerShell in the project directory:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Before starting the app, edit `.env` and enter your local MySQL credentials.
The file is ignored by Git and must not be shared. Then apply the database
migrations and start the app:

```powershell
python -m alembic upgrade head
python -m uvicorn app.main:app --reload
```

Alembic tracks schema changes in the database. Review generated migration files
before applying them; migrations can alter existing data and tables.

Open `http://127.0.0.1:8000/` to use the web interface,
`http://127.0.0.1:8000/docs` for the API documentation, or
`http://127.0.0.1:8000/health` to check that the application is running.
The health endpoint checks the application process only; it does not check a database.

## Project layout

```text
app/
  main.py             # FastAPI app and router registration
  database.py         # SQLAlchemy engine and request sessions
  models/             # SQLAlchemy table definitions
  routes/health.py    # Application health endpoint
migrations/           # Alembic schema migrations
```

## Database identifiers

Each table uses a descriptive primary key: `business_id`, `user_id`,
`session_id`, `customer_id`, `product_id`, `purchase_id`, `purchase_item_id`,
`invoice_id`, `invoice_item_id`, `payment_id`, or `movement_id`. Foreign keys
use the same name as the identifier they refer to. For example,
`products.business_id` references `businesses.business_id`.

API responses now use these names instead of a generic `id` (for example,
`product_id` and `invoice_id`). Existing API clients using `id` must be updated.
The identifier migration preserves existing values and relationships.

The interface displays purchase and invoice numbers with prefixes, for example
`PUR-00025` and `INV-00025`. The underlying database IDs and API fields remain
numeric; the prefixes are only for display.

## Register a business

Use `POST /auth/register` in `/docs` with `business_name`, `owner_name`,
`email`, and `password` (8–128 characters). This creates the business and
its Owner in one transaction. The response does not contain the password.
Email addresses are unique across the system. Registration does not
automatically sign the owner in yet.

## Log in and out

Use `POST /auth/login` with email, password, role (`owner` or `salesperson`),
and business name. Owners and salespeople use the
same endpoint. It sets an HTTP-only session cookie; `GET /auth/me` returns the
current user and business, and `POST /auth/logout` revokes the session.
Sessions expire after eight hours and inactive users cannot use them.

For local HTTP development `SESSION_COOKIE_SECURE=false` is the default. Set
`SESSION_COOKIE_SECURE=true` in production and serve the app over HTTPS.
Login rate limiting, password changes, and full role authorization are still
to be implemented before production use.

## Employees

An authenticated owner can use `POST /employees` to create a salesperson using
their name, email, and password, `GET /employees` to list salespeople in their
business, and `PATCH /employees/{employee_id}/deactivate` to disable access. Salespeople
cannot use these endpoints. The owner must share credentials privately; there
is currently no password-change or password-reset feature.

## Overview figures

### Activation analytics

The owner overview includes an activation analytics panel. Set a private,
random `ANALYTICS_ADMIN_TOKEN` of at least 32 characters in the server's
environment and restart the application. An owner must enter this token to
view the aggregate report. Keep it outside the repository and use HTTPS in
deployment; anyone with an owner account and the token can see aggregate data
across businesses.

The funnel counts non-demo businesses registered at least 72 hours ago that
added a product and completed their first sale, in that order, within 72 hours
of registration. Event totals cover registrations, product and customer
creation, purchases, sales, subsequent payments and successful memo drafts.
Events start being recorded after this feature is deployed; earlier activity is
not backfilled. A new deployment has no mature cohort for the first 72 hours.
Demo businesses are excluded from both funnel and event totals.

### Create a demo business

After applying migrations, set the following environment variables in the
PowerShell session, replacing the placeholders with two distinct unused email
addresses and strong passwords. Never commit or publish real passwords.

```powershell
$env:ALLOW_DEMO_SEED = '1'
$env:DEMO_OWNER_EMAIL = 'owner@example.com'
$env:DEMO_OWNER_PASSWORD = '<choose-a-strong-password>'
$env:DEMO_SALESPERSON_EMAIL = 'sales@example.com'
$env:DEMO_SALESPERSON_PASSWORD = '<choose-another-strong-password>'
python -m scripts.seed_demo
```

This creates a separate `Oleyn Demo Shop` with both roles, products, stock,
a customer and an example sale with a due balance. Both roles log in using that
business name. Existing accounts are not overwritten; reuse of a demo email or
demo business name is rejected. Set `DEMO_BUSINESS_NAME` to choose a different
name. Share demo login details with the evaluator through the agreed private
submission channel.

The overview's optional date range filters sales and estimated gross profit by
sale date in the device's time zone. The end date is inclusive. Stock purchase
value, stock market value, and outstanding customer due are current balances.
Sold value is the total invoiced, including unpaid amounts.

Only the owner sees estimated purchase value and gross profit. Both use each
product's current purchase cost; costs are not saved per sold unit, so changing
a product cost can change estimates for past periods. Gross profit excludes
other business expenses. When a required cost is missing, the affected value
is unavailable rather than treating the cost as zero.

Estimated current profit is estimated gross profit minus the current total
customer due. The date filter applies to gross profit, but total due still
includes all unpaid invoices, including invoices outside the selected dates.
This indicator can be negative and is not cash profit for the selected period.

## Products and stock

The owner can use `POST /products` to add a product. Supply a name, selling
price, optional purchase cost and SKU, and optional whole-number opening stock.
When no SKU is provided, the server generates one. SKUs are unique per business.

Owners can optionally add or replace a product image in the product form. Images
must be JPEG or PNG and no larger than 2 MB. They are stored in the database;
owners and salespeople can view images for products in their own business. To use
this feature after updating, install the requirements and run `alembic upgrade head`.
The API accepts the image as multipart `file` at `PUT /products/{product_id}/image`
and serves it to authenticated users at `GET /products/{product_id}/image`.

Both roles can list products with `GET /products`, view one with
`GET /products/{product_id}`, read its current stock at `GET /products/{product_id}/stock`, and
view stock history at `GET /products/{product_id}/history`. Salesperson responses do
not include purchase costs or free-text adjustment reasons.

Only owners can update product details with `PATCH /products/{product_id}` or adjust
stock with `POST /products/{product_id}/adjustments`, providing a signed
`quantity_change` and a `reason`. Stock may not go below zero. The product's
balance and the corresponding movement are saved together. Every future
stock-changing flow must lock the product and update both records in the same
transaction. Quantities currently support whole units only.

These endpoints require a login session. They do not yet include duplicate-request protection for
stock adjustments. Avoid retrying an adjustment until its result is known.

## Purchases and memo drafts

Owners can create a manual purchase with `POST /purchases`. Include an
`Idempotency-Key` header containing a UUID, and a body such as:

```json
{
  "supplier_name": "Example supplier",
  "items": [{"product_id": 1, "quantity": 5, "unit_price": "100.00"}]
}
```

Reuse the same key and identical purchase details when retrying. The first
successful request returns 201; a retry returns the same purchase with 200.
Reusing the key with different details returns 409. Stock, purchase items,
and stock movements are committed together. `GET /purchases` and
`GET /purchases/{purchase_id}` are owner-only because they expose purchase prices.

`POST /purchases/memo-draft` accepts a JPEG or PNG up to 5 MB as a multipart
`file`. It uses LangChain's Google integration to send the image to Google's Gemini API using `GOOGLE_API_KEY` and
the optional `GEMINI_MODEL` setting. It returns an untrusted draft only: the
owner must review all fields, match items to product IDs, and submit the
normal purchase request to save. If the service is unavailable, the endpoint
returns 503 and the manual purchase endpoint remains available. Uploaded
images are sent to Google; do not upload confidential documents without the
business's permission. Gemini usage may incur charges.

The server retries a Google 503 or timeout once after a short pause. Each
attempt has a 20-second HTTP timeout, so a retry can make scanning slower and
may consume additional quota. Other errors, including 429 quota errors, are not
automatically retried.
LangChain still depends on Google's service, so it cannot prevent Google 503 errors or network timeouts.

The default model is configurable because availability and pricing can vary.
AI output is not validated for accuracy. See [Google's structured-output documentation](https://ai.google.dev/gemini-api/docs/structured-output)
for the API format.

If a memo scan returns 503, check the server terminal for a warning beginning
`Memo extraction failed:`. It identifies a timeout, connection problem, Google
HTTP status, invalid response, or missing configuration. The warning excludes
API keys and memo contents. The public API still returns a generic message and
manual purchase entry remains available.

## Customers, sales, and invoices

Both owners and salespeople can create customers with `POST /customers` and
view their running dues at `GET /customers` or `GET /customers/{customer_id}`.
Create a sale with `POST /sales`, a UUID `Idempotency-Key` header, and a body:

```json
{
  "customer_id": 1,
  "items": [{"product_id": 1, "quantity": 2}],
  "initial_payment": "400.00"
}
```

The server uses the product's current selling price; clients cannot submit a
price. Each invoice stores the names, SKU, and price at the time of sale.
Stock is locked and checked before the invoice, initial payment, and movements
are committed together. A retry with the same key and body returns the existing
invoice; a different body with that key returns 409.

Record subsequent payments with `POST /sales/{invoice_id}/payments` using a
new UUID `Idempotency-Key` and a body such as `{"amount":"200.00"}`. Reuse
that key on a retry. Payments greater than the remaining invoice due are
rejected. `GET /sales/{invoice_id}` returns the invoice and current paid/due amounts;
`GET /sales/{invoice_id}/print` shows a printable invoice in the browser. Both roles
can access their business's invoices; purchase costs are never included.

In Customers & dues, a customer can make one payment against their total due.
`POST /customers/{customer_id}/payments` accepts the same amount and UUID
`Idempotency-Key` format. The server applies the payment to the oldest unpaid
invoices first and saves all allocations in one transaction. Retries with the
same key return the original payment; amounts above the customer's due are rejected.

The customer history view shows all sales and current invoice balances, plus
payments made against the customer's total due. Payments covering multiple invoices
appear once. Both roles can read the underlying invoice history for their own
business at `GET /customers/{customer_id}/history`.

Invoice and payment timestamps are stored as UTC and returned with a `Z`
suffix. Older product and purchase timestamps use the database's local clock
and have not yet been migrated to UTC. Returns, discounts, payment reversals,
are not implemented yet.

To run the tests against an isolated in-memory database:

```powershell
python -m pip install -r requirements-dev.txt
python -m unittest discover -s tests -v
```
