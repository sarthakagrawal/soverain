export interface CostInput {
  body: number | null;
  attachments: number | null;
  overhead: number | null;
  bucket: number | null;
  setup: number | null;
  rtt: number | null;
  trips: number | null;
  mbps: number | null;
  crypto: number | null;
  parse: number | null;
  render: number | null;
  sync: number | null;
  cached: boolean;
}
export const COST_KEYS = ["body", "attachments", "overhead", "bucket", "setup", "rtt", "trips", "mbps", "crypto", "parse", "render", "sync"] as const;

/** {<Unknown is distinct from zero. This serial sensitivity model has no built-in Tor measurements and never silently supplies them. ^contract ^uncertainty>} */
export function calculate(input: CostInput) {
  for (const key of COST_KEYS) {
    const v = input[key];
    if (v !== null && (!Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER || key === "mbps" && v === 0 || ["body", "attachments", "overhead", "bucket", "trips"].includes(key) && !Number.isSafeInteger(v))) throw new Error(`Invalid ${key}`);
  }
  const known = (keys: (keyof CostInput)[]) => keys.every(k => input[k] !== null);
  const base = input.cached ? 0 : known(["body", "attachments", "overhead"]) ? input.body! + input.attachments! + input.overhead! : null;
  const wire = input.cached ? 0 : base !== null && input.bucket !== null ? (input.bucket > 0 ? Math.ceil(base / input.bucket) * input.bucket : base) : null;
  if (wire !== null && !Number.isSafeInteger(wire)) throw new Error("Wire size exceeds safe range");
  const transfer = input.cached ? 0 : wire !== null && input.mbps !== null ? wire * 8 / (input.mbps * 1000) : null;
  const setup = input.cached ? 0 : input.setup;
  const rounds = input.cached ? 0 : known(["trips", "rtt"]) ? input.trips! * input.rtt! : null;
  const parts = { setup, rounds, transfer, crypto: input.crypto, parse: input.parse, render: input.render, sync: input.sync };
  const missing = Object.entries(parts).filter(([,v]) => v === null).map(([k]) => k);
  const total = missing.length ? null : Object.values(parts).reduce<number>((sum, v) => sum + v!, 0);
  return { base, wire, padding: base !== null && wire !== null ? wire - base : null, parts, missing, total };
}
