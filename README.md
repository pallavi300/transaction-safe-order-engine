# Transaction-Safe Order Engine (Node.js + MongoDB)

This project implements a **fault-tolerant order processing system** with:
- **Atomic inventory updates**
- **Concurrency safety** (multiple users ordering last item)
- **Idempotency** (safe retries via `Idempotency-Key`)
- **Failure handling** (payment failure / out-of-stock)

## Requirements
- Node.js 18+ (recommended)
- MongoDB **replica set** (required for transactions)
- Docker (optional, recommended to start MongoDB replica set easily)

## Steps to run the project

### Option A (recommended): Run MongoDB replica set using Docker

1. Start MongoDB as a **replica set** (required for transactions):

```bash
docker compose up -d
```

2. Create env file:

```bash
cp .env.example .env
```

3. Install dependencies and start:

```bash
npm install
npm run dev
```

Server runs on `http://localhost:3000`.

### Option B: Run MongoDB replica set without Docker (local `mongod`)

1. Start `mongod` with replica set enabled (keep this terminal running):

```bash
mkdir -p ~/mongo-data/order-engine
mongod --dbpath ~/mongo-data/order-engine --replSet rs0 --port 27017 --bind_ip 127.0.0.1
```

2. Initiate replica set (run once):

```bash
mongosh "mongodb://127.0.0.1:27017/admin" --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
```

3. Verify PRIMARY:

```bash
mongosh "mongodb://127.0.0.1:27017/admin" --eval 'rs.status().members.map(m=>({name:m.name,stateStr:m.stateStr}))'
```

4. Create env file and point it to the replica set host:

```bash
cp .env.example .env
```

Set:

```text
MONGODB_URI=mongodb://127.0.0.1:27017/order_engine?replicaSet=rs0
```

5. Install dependencies and start:

```bash
npm install
npm run dev
```

## Quick demo

### Create a product

```bash
curl -X POST http://localhost:3000/products \
  -H "Content-Type: application/json" \
  -d '{"name":"Pen","price":10,"stock":5}'
```

### Place an order (idempotent)

```bash
curl -X POST http://localhost:3000/orders \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000" \
  -d '{"userId":"u1","items":[{"productId":"<PRODUCT_ID>","qty":2}]}'
```

### Get an order

```bash
curl http://localhost:3000/orders/<ORDER_ID>
```

## REST API

### Endpoints
- `GET /health`
- `POST /products` (create product)
- `GET /products` (list products)
- `GET /products/:id` (get product)
- `POST /orders` (place an order; idempotent via `Idempotency-Key`)
- `GET /orders/:id` (get order)

### Order states
- `INIT` → `PROCESSING` → `SUCCESS` / `FAILED`
- `ROLLED_BACK` exists for completeness. In this implementation, rollback is achieved by **aborting the transaction**, so no compensating inventory update is required.

## APIs

### Create a product

```bash
curl -X POST http://localhost:3000/products \
  -H "Content-Type: application/json" \
  -d '{"name":"Pen","price":10,"stock":5}'
```

### Place an order (idempotent)

```bash
curl -X POST http://localhost:3000/orders \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000" \
  -d '{"userId":"u1","items":[{"productId":"<PRODUCT_ID>","qty":2}]}'
```

Order states:
- `INIT` → `PROCESSING` → `SUCCESS` / `FAILED`
- `ROLLED_BACK` exists for completeness, but this implementation rolls back by **aborting the transaction** (so no compensating update is required).

### Get an order

```bash
curl http://localhost:3000/orders/<ORDER_ID>
```

## Design notes

### Transaction handling approach
- Uses **MongoDB multi-document transactions** via `session.withTransaction`.
- All critical actions happen in **one transaction**:
  - idempotency reservation
  - order creation + state transitions
  - inventory decrement (atomic)
  - payment decision (simulated)
- If payment fails or any item is out of stock, the transaction **throws** and MongoDB rolls back changes automatically.

### Inventory locking strategy
Uses a **pessimistic-style atomic update**:
- For each item:
  - `updateOne({ _id, stock: { $gte: qty } }, { $inc: { stock: -qty } })`
- Under concurrency, only one transaction can satisfy `stock >= qty` for the last unit.

### Failure & rollback mechanism
- **Out of stock (partial failure)**: if any item cannot be decremented, the transaction aborts and **no inventory is deducted**.
- **Payment failure**: order is marked `FAILED` and the transaction aborts, so **inventory deduction is rolled back**.

### Idempotency
`Idempotency-Key` is enforced using the `idempotency_keys` collection:
- Unique index on `key`
- Stores a `requestHash` so the same key cannot be reused with a different payload (returns `409`)
- Stores `orderId` and a `COMPLETED` status for replay
- TTL cleanup via `expiresAt`

### Retry strategy (transient transaction errors)
`src/db/withTransactionRetry.cjs` retries the whole transaction on:
- `TransientTransactionError`
- `UnknownTransactionCommitResult`

### Payment simulation
Config via `.env`:
- `PAYMENT_MODE`: `always_success` | `always_fail` | `random`
- `PAYMENT_SUCCESS_RATE`: used only in random mode

Simulation is deterministic per `Idempotency-Key` + total amount, so retries are stable.

### Architecture
- **Routes**: `src/routes/*`
- **Services**: `src/services/*` (business logic)
- **Models**: `src/models/*` (Mongoose schemas)
- **DB helpers**: `src/db/*` (Mongo connect + transaction retry)

## Running tests

These are **integration tests** and require a running MongoDB **replica set**.

1. Start Mongo replica set:

```bash
docker compose up -d
```

2. Run:

```bash
RUN_DB_TESTS=1 npm test
```

Tests run against `MONGODB_URI` (defaults to `mongodb://localhost:27017/order_engine_test?replicaSet=rs0`).

