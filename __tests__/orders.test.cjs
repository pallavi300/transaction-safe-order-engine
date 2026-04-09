const request = require("supertest");
const mongoose = require("mongoose");

const { createApp } = require("../src/app.cjs");
const { createLogger } = require("../src/logger.cjs");
const { connectMongo, disconnectMongo } = require("../src/db/mongoose.cjs");
const { Product } = require("../src/models/Product.cjs");

let app;
let logger;
const shouldRunDbTests = process.env.RUN_DB_TESTS === "1";

jest.setTimeout(20_000);

beforeAll(async () => {
  if (!shouldRunDbTests) return;
  process.env.LOG_LEVEL = "silent";
  process.env.PAYMENT_MODE = "always_success";
  process.env.MONGODB_URI =
    process.env.MONGODB_URI || "mongodb://localhost:27017/order_engine_test?replicaSet=rs0";
  process.env.MONGOOSE_SERVER_SELECTION_TIMEOUT_MS = process.env.MONGOOSE_SERVER_SELECTION_TIMEOUT_MS || "1500";

  logger = createLogger({ level: "silent" });
  try {
    await connectMongo({ mongoUri: process.env.MONGODB_URI, logger });
    app = createApp({ logger });
  } catch (err) {
    throw err;
  }
});

afterAll(async () => {
  if (shouldRunDbTests) await disconnectMongo({ logger: null });
});

beforeEach(async () => {
  if (shouldRunDbTests) await mongoose.connection.db.dropDatabase();
});

function itIfMongo(name, fn) {
  return shouldRunDbTests ? test(name, fn) : test.skip(name, fn);
}

itIfMongo("creates product and places order successfully", async () => {
  const p = await Product.create({ name: "Pen", price: 10, stock: 5 });

  const res = await request(app)
    .post("/orders")
    .set("Idempotency-Key", "k1")
    .send({ userId: "u1", items: [{ productId: String(p._id), qty: 2 }] });

  expect(res.status).toBe(201);
  expect(res.body.order.state).toBe("SUCCESS");

  const updated = await Product.findById(p._id);
  expect(updated.stock).toBe(3);
});

itIfMongo("idempotency: same key same payload returns same order, no double deduction", async () => {
  const p = await Product.create({ name: "Book", price: 50, stock: 10 });

  const body = { userId: "u1", items: [{ productId: String(p._id), qty: 3 }] };

  const r1 = await request(app).post("/orders").set("Idempotency-Key", "idem-1").send(body);
  const r2 = await request(app).post("/orders").set("Idempotency-Key", "idem-1").send(body);

  expect(r1.status).toBe(201);
  expect(r2.status).toBe(200);
  expect(r2.body.idempotentReplay).toBe(true);
  expect(r1.body.order._id).toBe(r2.body.order._id);

  const updated = await Product.findById(p._id);
  expect(updated.stock).toBe(7);
});

itIfMongo("idempotency: same key different payload returns 409", async () => {
  const p1 = await Product.create({ name: "A", price: 5, stock: 10 });
  const p2 = await Product.create({ name: "B", price: 5, stock: 10 });

  const r1 = await request(app)
    .post("/orders")
    .set("Idempotency-Key", "idem-2")
    .send({ userId: "u1", items: [{ productId: String(p1._id), qty: 1 }] });
  expect(r1.status).toBe(201);

  const r2 = await request(app)
    .post("/orders")
    .set("Idempotency-Key", "idem-2")
    .send({ userId: "u1", items: [{ productId: String(p2._id), qty: 1 }] });
  expect(r2.status).toBe(409);
});

itIfMongo("partial failure: one item out of stock -> order fails and inventory is unchanged", async () => {
  // Payment always success so only stock drives failure.
  const p1 = await Product.create({ name: "X", price: 10, stock: 2 });
  const p2 = await Product.create({ name: "Y", price: 10, stock: 0 });

  const res = await request(app)
    .post("/orders")
    .set("Idempotency-Key", "k-partial")
    .send({
      userId: "u1",
      items: [
        { productId: String(p1._id), qty: 1 },
        { productId: String(p2._id), qty: 1 },
      ],
    });

  expect(res.status).toBe(400);

  const p1u = await Product.findById(p1._id);
  const p2u = await Product.findById(p2._id);
  expect(p1u.stock).toBe(2);
  expect(p2u.stock).toBe(0);
});

itIfMongo("payment failure -> inventory unchanged", async () => {
  process.env.PAYMENT_MODE = "always_fail";
  const p = await Product.create({ name: "Z", price: 10, stock: 2 });

  const res = await request(app)
    .post("/orders")
    .set("Idempotency-Key", "k-payfail")
    .send({ userId: "u1", items: [{ productId: String(p._id), qty: 1 }] });

  expect(res.status).toBe(400);

  const updated = await Product.findById(p._id);
  expect(updated.stock).toBe(2);

  process.env.PAYMENT_MODE = "always_success";
});

itIfMongo("concurrency: only one order succeeds for last item", async () => {
  const p = await Product.create({ name: "Last", price: 1, stock: 1 });

  const makeReq = (k) =>
    request(app)
      .post("/orders")
      .set("Idempotency-Key", k)
      .send({ userId: "u1", items: [{ productId: String(p._id), qty: 1 }] });

  const results = await Promise.allSettled([makeReq("c1"), makeReq("c2"), makeReq("c3"), makeReq("c4"), makeReq("c5")]);
  const statuses = results.map((r) => (r.status === "fulfilled" ? r.value.status : 0));

  const successCount = statuses.filter((s) => s === 201).length;
  expect(successCount).toBe(1);

  const updated = await Product.findById(p._id);
  expect(updated.stock).toBe(0);
});

