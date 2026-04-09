require("dotenv").config();

const { loadConfig } = require("./config.cjs");
const { createLogger } = require("./logger.cjs");
const { connectMongo } = require("./db/mongoose.cjs");
const { createApp } = require("./app.cjs");

async function main() {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.LOG_LEVEL });

  await connectMongo({ mongoUri: config.MONGODB_URI, logger });

  const app = createApp({ logger });

  const server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT }, "HTTP server listening");
  });

  const shutdown = async (signal) => {
    logger.info({ signal }, "Shutting down");
    server.close(() => {
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});

