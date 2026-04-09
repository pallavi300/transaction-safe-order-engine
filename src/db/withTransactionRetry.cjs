const mongoose = require("mongoose");

function isTransientTransactionError(err) {
  const labels = err?.errorLabels;
  if (Array.isArray(labels) && labels.includes("TransientTransactionError")) return true;
  if (Array.isArray(labels) && labels.includes("UnknownTransactionCommitResult")) return true;
  return false;
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

/**
 * Runs a MongoDB transaction with retry for transient errors.
 *
 * @template T
 * @param {{
 *   logger: any,
 *   maxRetries?: number,
 *   fn: (session: mongoose.ClientSession) => Promise<T>
 * }} params
 */
async function withTransactionRetry({ logger, maxRetries = 5, fn }) {
  const session = await mongoose.startSession();
  try {
    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      attempt += 1;
      try {
        const result = await session.withTransaction(async () => fn(session), {
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority" },
        });
        return result;
      } catch (err) {
        const canRetry = attempt < maxRetries && isTransientTransactionError(err);
        logger.warn(
          { attempt, maxRetries, canRetry, err: { message: err?.message, code: err?.code, labels: err?.errorLabels } },
          "Transaction failed"
        );
        if (!canRetry) throw err;
        await sleep(Math.min(25 * 2 ** attempt, 500));
      }
    }
  } finally {
    await session.endSession();
  }
}

module.exports = { withTransactionRetry };

