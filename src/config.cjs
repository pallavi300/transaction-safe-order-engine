const z = require("zod");

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  MONGODB_URI: z.string().min(1).default("mongodb://localhost:27017/order_engine?replicaSet=rs0"),
  LOG_LEVEL: z.string().default("info"),
  PAYMENT_MODE: z.enum(["always_success", "always_fail", "random"]).default("random"),
  PAYMENT_SUCCESS_RATE: z.coerce.number().min(0).max(1).default(0.8),
});

function loadConfig(env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    const err = new Error(`Invalid configuration:\n${issues}`);
    err.cause = parsed.error;
    throw err;
  }
  return parsed.data;
}

module.exports = { loadConfig };

