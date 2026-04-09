const express = require("express");
const { z } = require("zod");

const { placeOrder } = require("../services/orderService.cjs");
const { Order } = require("../models/Order.cjs");
const { BadRequestError, NotFoundError } = require("../http/errors.cjs");

const ordersRouter = express.Router();

const createOrderSchema = z.object({
  userId: z.string().min(1),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        qty: z.number().int().positive(),
      })
    )
    .min(1),
});

ordersRouter.post("/", async (req, res, next) => {
  try {
    const idempotencyKey = req.header("Idempotency-Key");
    const body = createOrderSchema.safeParse(req.body);
    if (!body.success) throw new BadRequestError("Invalid request body");

    const result = await placeOrder({ logger: req.log, idempotencyKey, body: body.data });
    res.status(result.idempotentReplay ? 200 : 201).json({ order: result.order, idempotentReplay: result.idempotentReplay });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id) throw new BadRequestError("Missing id");
    const order = await Order.findById(id);
    if (!order) throw new NotFoundError("Order not found");
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

module.exports = { ordersRouter };

