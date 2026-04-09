const pino = require("pino");

function createLogger({ level }) {
  return pino({
    level,
    redact: {
      paths: ["req.headers.authorization"],
      remove: true,
    },
  });
}

module.exports = { createLogger };

