const express = require("express");
const { z } = require("zod");

const { Product } = require("../models/Product.cjs");
const { BadRequestError, NotFoundError } = require("../http/errors.cjs");

const productsRouter = express.Router();

const createProductSchema = z.object({
  name: z.string().min(1),
  price: z.number().nonnegative(),
  stock: z.number().int().nonnegative(),
});

productsRouter.post("/", async (req, res, next) => {
  try {
    const parsed = createProductSchema.safeParse(req.body);
    if (!parsed.success) throw new BadRequestError("Invalid request body");

    const p = await Product.create(parsed.data);
    res.status(201).json({ product: p });
  } catch (err) {
    next(err);
  }
});

productsRouter.get("/", async (_req, res, next) => {
  try {
    const products = await Product.find().sort({ createdAt: -1 });
    res.json({ products });
  } catch (err) {
    next(err);
  }
});

productsRouter.get("/:id", async (req, res, next) => {
  try {
    const p = await Product.findById(req.params.id);
    if (!p) throw new NotFoundError("Product not found");
    res.json({ product: p });
  } catch (err) {
    next(err);
  }
});

module.exports = { productsRouter };

