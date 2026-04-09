const mongoose = require("mongoose");

async function connectMongo({ mongoUri, logger }) {
  mongoose.set("strictQuery", true);

  const serverSelectionTimeoutMS = Number(process.env.MONGOOSE_SERVER_SELECTION_TIMEOUT_MS || 10_000);
  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: Number.isFinite(serverSelectionTimeoutMS) ? serverSelectionTimeoutMS : 10_000,
  });

  logger.info({ mongoUri }, "MongoDB connected");
}

async function disconnectMongo({ logger }) {
  await mongoose.disconnect();
  if (logger) logger.info("MongoDB disconnected");
}

module.exports = { connectMongo, disconnectMongo };

