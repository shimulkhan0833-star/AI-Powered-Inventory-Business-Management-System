# Architecture, data model and API

## Architecture

```mermaid
flowchart LR
    B[Browser: HTML, CSS, JavaScript] -->|HTTPS in deployment| API[FastAPI routes and services]
    API -->|SQLAlchemy| DB[(MySQL)]
    API -->|memo image and prompt| AI[Google Gemini via LangChain]
    API -->|business events| DB
    B -->|owner session and analytics token| API
    API -->|aggregate funnel| B
    M[Alembic migrations] --> DB
```

The app serves its browser interface and JSON API from FastAPI. The database contains multiple businesses; queries must restrict records to the signed-in user's `business_id`. An HTTP-only session cookie identifies the user. Routes enforce owner or salesperson access. Owner-only purchase data and profit/cost fields are restricted on the server. Images submitted for memo extraction are sent to Google; the returned draft requires human review. Analytics events are saved in MySQL; the aggregate funnel requires an owner session and a separate server-configured token. No other external analytics service is required.

**Sale walkthrough:** (1) The user selects a customer and products, quantities and payment. (2) The browser sends `POST /sales` with a unique idempotency key and the session cookie. (3) The server validates the request, checks the customer and products belong to the business, obtains current selling prices, and locks and checks product stock. (4) It creates the invoice and item snapshots, reduces stock, records stock movements and any initial payment, and commits the changes together. (5) The response shows total, paid and due. A retry with the same key and body returns the existing invoice; a different body with the same key is rejected. Insufficient stock or another validation failure does not partially save the sale.

## Main data model

```mermaid
erDiagram
    BUSINESS ||--o{ USER : employs
    BUSINESS ||--o{ PRODUCT : owns
    BUSINESS ||--o{ CUSTOMER : serves
    USER ||--o{ LOGIN_SESSION : has
    PRODUCT ||--o{ STOCK_MOVEMENT : records
    USER ||--o{ STOCK_MOVEMENT : performs
    BUSINESS ||--o{ PURCHASE : records
    PURCHASE ||--|{ PURCHASE_ITEM : contains
    PRODUCT ||--o{ PURCHASE_ITEM : purchased
    CUSTOMER ||--o{ SALES_INVOICE : receives
    SALES_INVOICE ||--|{ SALES_INVOICE_ITEM : contains
    PRODUCT ||--o{ SALES_INVOICE_ITEM : sold
    SALES_INVOICE ||--o{ PAYMENT : receives
    CUSTOMER_PAYMENT ||--o{ PAYMENT : allocates
    BUSINESS ||--o{ ANALYTICS_EVENT : generates
```

| Entity | Key columns and purpose |
|---|---|
| `businesses` | `business_id` primary key; tenant and demo flag |
| `users`, `login_sessions` | `user_id`, `session_id`; business membership, role and login sessions |
| `products`, `product_images` | `product_id`, `business_id`, SKU, prices, cached `stock_quantity`; optional image |
| `stock_movements` | `movement_id`, business, product, actor, signed quantity, type, reason and time |
| `purchases`, `purchase_items` | `purchase_id`, `purchase_item_id`, supplier, product, quantity and recorded unit price |
| `customers` | `customer_id`, `business_id`, contact details |
| `sales_invoices`, `sales_invoice_items` | `invoice_id`, `invoice_item_id`; sale, customer, actor, item and price snapshots |
| `payments`, `customer_payments` | `payment_id`, `customer_payment_id`; invoice payments and a grouped payment across invoices |
| `analytics_events` | `analytics_event_id`, business, actor, event name and time |

Current stock is stored in `products.stock_quantity` for fast reads. Every supported stock-changing operation writes a movement and adjusts this balance in the same transaction; the history explains who changed what and why. This improves traceability over only keeping a mutable stock number. The implementation must maintain that invariant in every new stock flow. Customer due is derived from invoice totals less payments; an overall customer payment is allocated to the oldest unpaid invoices. Returns, refunds and payment reversals are not yet supported.

## API overview

All non-authentication operations require a session. Business data is scoped to the logged-in user's business. `Owner` means server-enforced owner access.

| Method and path | Purpose | Access |
|---|---|---|
| POST `/auth/register`, `/auth/login`; GET `/auth/me`; POST `/auth/logout` | Register, authenticate, inspect or end a session | Public for register/login; session for me/logout |
| GET, POST `/employees`; PATCH `/employees/{employee_id}/deactivate` | Team management | Owner |
| GET, POST `/products`; GET, PATCH `/products/{product_id}` | List, create, view and edit products | List/read: both; write: owner |
| GET, PUT `/products/{product_id}/image` | View or replace an image | Read: both; write: owner |
| GET `/products/{product_id}/stock`, `/products/{product_id}/history`; POST `/products/{product_id}/adjustments` | Stock and movement history | Read: both; adjustment: owner |
| GET, POST `/purchases`; GET `/purchases/{purchase_id}`; POST `/purchases/memo-draft` | Purchases and AI draft | Owner |
| GET, POST `/customers`; GET `/customers/{customer_id}`, `/customers/{customer_id}/history`; POST `/customers/{customer_id}/payments` | Customers, history and customer-level payments | Both |
| GET, POST `/sales`; GET `/sales/{invoice_id}`, `/sales/{invoice_id}/print`; POST `/sales/{invoice_id}/payments` | Sales, invoice and payments | Both |
| GET `/analytics/funnel` | Aggregate activation report | Owner and `X-Analytics-Token` |
| GET `/health` | Process health, not database health | Public |

### POST /sales

Headers: authenticated session and `Idempotency-Key: <UUID>`. Example request:

```json
{"customer_id":1,"items":[{"product_id":1,"quantity":2}],"initial_payment":"400.00"}
```

The server chooses the selling price. An illustrative 201 response for two items priced at 350 each, with a 400 initial payment, is:

```json
{
  "invoice_id": 1, "business_id": 1, "business_name": "Demo Shop",
  "customer_id": 1, "customer_name": "Demo Customer", "user_id": 2,
  "salesperson_name": "Demo Salesperson", "created_at": "2026-11-29T10:00:00Z",
  "total": "700.00", "paid": "400.00", "due": "300.00",
  "items": [{"product_id": 1, "product_name": "Rice", "sku": "RICE", "quantity": 2, "unit_price": "350.00"}],
  "payments": [{"payment_id": 1, "invoice_id": 1, "customer_payment_id": null, "user_id": 2, "amount": "400.00", "created_at": "2026-11-29T10:00:00Z"}]
}
```

A matching retry returns 200 and the same invoice. Invalid input produces 422; missing or invalid session 401; an inaccessible customer or product 404; insufficient stock or reuse of a key with different data 409. Errors use a `detail` field. See `/docs` for the generated schema and exact validation details.

### POST /purchases/memo-draft

Owner session required. Submit multipart `file` containing a JPEG or PNG up to 5 MB. A successful response is a draft such as:

```json
{"supplier_name":"Example supplier","items":[{"product_name":"Rice","quantity":"2","unit_price":"350"}],"note":"AI draft only. Review every field and select matching products before saving."}
```

Unclear fields can be null. An invalid image type receives 400; an oversized image 413; an unauthenticated user 401; a salesperson 403; and an unavailable or invalid AI response 503. For example, 503 returns `{"detail":"AI extraction unavailable. Enter the purchase manually."}`. This endpoint does not create a purchase or change stock. The owner reviews, matches product IDs and submits `POST /purchases` with a UUID idempotency key, or enters the purchase manually.

**Known limitations:** no password reset, returns or refunds; adjustment requests are not idempotent. Older product/purchase timestamps use the database's local clock while newer sale/payment timestamps use UTC. Overview profit is an estimate based on current purchase cost, not historical inventory costing or net profit. HTTPS, secure cookies and operational controls must be configured before public deployment.
