const mongoose = require("mongoose");

const IDEMPOTENCY_STATUS = ["IN_PROGRESS", "COMPLETED"];

const idempotencyKeySchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    requestHash: { type: String, required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    status: { type: String, enum: IDEMPOTENCY_STATUS, required: true, default: "IN_PROGRESS" },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true }
);

idempotencyKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const IdempotencyKey = mongoose.model("IdempotencyKey", idempotencyKeySchema);

module.exports = { IdempotencyKey, IDEMPOTENCY_STATUS };

