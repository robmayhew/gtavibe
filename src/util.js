// Small helpers with no dependencies (safe to import from tests).

export function hashString(s) {
  let h = 2166136261;
  for (const ch of String(s)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic choice from a list, so everyone with the same content sees the same thing. */
export function pick(list, key) {
  return list[hashString(key) % list.length];
}
