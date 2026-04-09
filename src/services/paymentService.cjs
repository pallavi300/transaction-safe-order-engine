function mulberry32(seed) {
  let t = seed >>> 0;
  return function next() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStringToUint32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Payment simulation. Deterministic for a given idempotency key + order total.
 * This helps retries remain stable and testable.
 */
function simulatePayment({ idempotencyKey, totalAmount, config }) {
  const mode = config.PAYMENT_MODE;
  if (mode === "always_success") return { ok: true };
  if (mode === "always_fail") return { ok: false, reason: "PAYMENT_FAILED" };

  const seed = hashStringToUint32(`${idempotencyKey}:${totalAmount}`);
  const rnd = mulberry32(seed)();
  const ok = rnd < config.PAYMENT_SUCCESS_RATE;
  return ok ? { ok: true } : { ok: false, reason: "PAYMENT_FAILED" };
}

module.exports = { simulatePayment };

