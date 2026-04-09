const express = require("express");
const pinoHttp = require("pino-http");

const { ordersRouter } = require("./routes/orders.cjs");
const { productsRouter } = require("./routes/products.cjs");

function createApp({ logger }) {
  const app = express();

  app.use(express.json({ limit: "1mb" }));
  app.use(pinoHttp({ logger }));

  app.get("/health", (_req, res) => res.json({ ok: true }));

  app.use("/products", productsRouter);
  app.use("/orders", ordersRouter);

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    req.log.error({ err }, "Unhandled error");
    const status = err?.statusCode || err?.status || 500;
    res.status(status).json({
      error: {
        message: err?.publicMessage || err?.message || "Internal Server Error",
        code: err?.code,
      },
    });
  });

  return app;
}

module.exports = { createApp };

