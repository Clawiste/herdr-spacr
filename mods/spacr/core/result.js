/**
 * @template T
 * @template E
 * @typedef {{ ok: true, value: T } | { ok: false, error: E }} Result
 */

/**
 * @template T
 * @param {T} value
 * @returns {{ ok: true, value: T }}
 */
export function ok(value) {
  return { ok: true, value };
}

/**
 * @template E
 * @param {E} error
 * @returns {{ ok: false, error: E }}
 */
export function fail(error) {
  return { ok: false, error };
}
