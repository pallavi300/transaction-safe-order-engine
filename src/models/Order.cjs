const mongoose = require("mongoose");

const ORDER_STATES = ["INIT", "PROCESSING", "SUCCESS", "FAILED", "ROLLED_BACK"];

const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: "Product" },
    qty: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    items: { type: [orderItemSchema], required: true },
    totalAmount: { type: Number, required: true, min: 0 },
    state: { type: String, enum: ORDER_STATES, required: true, default: "INIT", index: true },
    idempotencyKey: { type: String, required: true, unique: true, index: true },
    failureReason: { type: String },
  },
  { timestamps: true }
);

const Order = mongoose.model("Order", orderSchema);

module.exports = { Order, ORDER_STATES };

