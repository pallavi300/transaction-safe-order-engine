const crypto = require("crypto");
const mongoose = require("mongoose");

const { withTransactionRetry } = require("../db/withTransactionRetry.cjs");
const { Product } = require("../models/Product.cjs");
const { Order } = require("../models/Order.cjs");
const { IdempotencyKey } = require("../models/IdempotencyKey.cjs");
const { BadRequestError, ConflictError, NotFoundError } = require("../http/errors.cjs");
const { simulatePayment } = require("./paymentService.cjs");
const { loadConfig } = require("../config.cjs");

function normalizeItems(items) {
  const merged = new Map();
  for (const it of items) {
    const pid = String(it.productId);
    const qty = Number(it.qty);
    if (!pid || !Number.isFinite(qty) || qty <= 0) throw new BadRequestError("Invalid items");
    merged.set(pid, (merged.get(pid) || 0) + qty);
  }
  return [...merged.entries()]
    .map(([productId, qty]) => ({ productId, qty }))
    .sort((a, b) => a.productId.localeCompare(b.productId));
}

function requestHash({ userId, items }) {
  const payload = JSON.stringify({ userId, items });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function minutesFromNow(mins) {
  return new Date(Date.now() + mins * 60_000);
}

async function placeOrder({ logger, idempotencyKey, body, configOverride }) {
  if (!idempotencyKey) throw new BadRequestError("Missing Idempotency-Key header");
  const userId = body?.userId;
  if (!userId || typeof userId !== "string") throw new BadRequestError("Missing/invalid userId");
  if (!Array.isArray(body?.items) || body.items.length === 0) throw new BadRequestError("Missing items");

  const itemsNorm = normalizeItems(body.items);
  const reqHash = requestHash({ userId, items: itemsNorm });

  const config = configOverride || loadConfig(process.env);

  return withTransactionRetry({
    logger,
    fn: async (session) => {
      // Idempotency gate (no duplicate-key exception path):
      // Upsert the idempotency record and inspect whether we inserted or loaded an existing record.
      const upsertRes = await IdempotencyKey.findOneAndUpdate(
        { key: idempotencyKey },
        {
          $setOnInsert: {
            key: idempotencyKey,
            requestHash: reqHash,
            status: "IN_PROGRESS",
            expiresAt: minutesFromNow(60 * 24),
          },
        },
        { upsert: true, new: true, rawResult: true, session }
      );

      const idem = upsertRes.value;
      const updatedExisting = Boolean(upsertRes?.lastErrorObject?.updatedExisting);

      if (updatedExisting) {
        if (!idem) throw new NotFoundError("Idempotency record not found");
        if (idem.requestHash !== reqHash) {
          throw new ConflictError("Idempotency-Key reused with different payload");
        }
        if (idem.status === "COMPLETED" && idem.orderId) {
          const existing = await Order.findById(idem.orderId).session(session);
          if (!existing) throw new NotFoundError("Order referenced by idempotency record not found");
          return { order: existing, idempotentReplay: true };
        }
        if (idem.orderId) {
          const existing = await Order.findById(idem.orderId).session(session);
          if (existing) return { order: existing, idempotentReplay: true, inProgress: true };
        }
        throw new ConflictError("Request already in progress for this Idempotency-Key");
      }

      // If we inserted an idempotency record but an order already exists (e.g., idempotency record got deleted),
      // treat it as a replay and re-link the idempotency record.
      const existingOrderByKey = await Order.findOne({ idempotencyKey }).session(session);
      if (existingOrderByKey) {
        await IdempotencyKey.updateOne(
          { key: idempotencyKey },
          { $set: { status: "COMPLETED", orderId: existingOrderByKey._id } }
        ).session(session);
        return { order: existingOrderByKey, idempotentReplay: true };
      }

      // Load products (consistent snapshot under transaction)
      const productIds = itemsNorm.map((i) => new mongoose.Types.ObjectId(i.productId));
      const products = await Product.find({ _id: { $in: productIds } }).session(session);
      if (products.length !== productIds.length) {
        throw new BadRequestError("One or more productIds not found");
      }

      const productById = new Map(products.map((p) => [String(p._id), p]));
      const orderItems = itemsNorm.map(({ productId, qty }) => {
        const p = productById.get(String(productId));
        return { productId: p._id, qty, unitPrice: p.price };
      });
      const totalAmount = orderItems.reduce((sum, it) => sum + it.qty * it.unitPrice, 0);

      // Create order in INIT, then PROCESSING (state tracking / tracing)
      const order = await Order.create(
        [
          {
            userId,
            items: orderItems,
            totalAmount,
            state: "PROCESSING",
            idempotencyKey,
          },
        ],
        { session }
      );
      const createdOrder = order[0];

      // Link idempotency record to order early (helps observability / in-progress reads)
      await IdempotencyKey.updateOne({ key: idempotencyKey }, { $set: { orderId: createdOrder._id } }).session(session);

      // Atomic inventory deduction: each item must have stock >= qty
      for (const it of itemsNorm) {
        const res = await Product.updateOne(
          { _id: it.productId, stock: { $gte: it.qty } },
          { $inc: { stock: -it.qty } }
        ).session(session);
        if (res.modifiedCount !== 1) {
          await Order.updateOne(
            { _id: createdOrder._id },
            { $set: { state: "FAILED", failureReason: `OUT_OF_STOCK:${it.productId}` } }
          ).session(session);
          throw new BadRequestError(`Out of stock for product ${it.productId}`);
        }
      }

      // Payment simulation (deterministic)
      const pay = simulatePayment({ idempotencyKey, totalAmount, config });
      if (!pay.ok) {
        await Order.updateOne(
          { _id: createdOrder._id },
          { $set: { state: "FAILED", failureReason: pay.reason || "PAYMENT_FAILED" } }
        ).session(session);
        // Abort whole transaction by throwing -> inventory deduction rolled back
        throw new BadRequestError("Payment failed");
      }

      await Order.updateOne({ _id: createdOrder._id }, { $set: { state: "SUCCESS" } }).session(session);
      await IdempotencyKey.updateOne({ key: idempotencyKey }, { $set: { status: "COMPLETED" } }).session(session);

      const finalOrder = await Order.findById(createdOrder._id).session(session);
      return { order: finalOrder, idempotentReplay: false };
    },
  });
}

module.exports = { placeOrder };

