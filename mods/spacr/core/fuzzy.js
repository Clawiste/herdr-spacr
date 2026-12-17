const WORD_BREAKS = "/-_. ";
const CONSECUTIVE_BONUS = 3;
const WORD_START_BONUS = 2;

/**
 * Matches the query's letters in order, ignoring case, anywhere in the text.
 * It takes the earliest place the query can end and, from there, the tightest
 * run of letters that still spells it.
 *
 * @param {string} query
 * @param {string} text
 * @returns {{ score: number, positions: number[] } | null}  Where each letter matched; null when the text does not contain the query.
 */
export function fuzzyMatch(query, text) {
  const wanted = query.toLowerCase();
  /** @type {(index: number) => string} */
  const letterAt = (index) => text.charAt(index).toLowerCase();

  let found = 0;
  let end = -1;
  for (let index = 0; index < text.length && found < wanted.length; index += 1) {
    if (letterAt(index) === wanted.charAt(found)) {
      found += 1;
      end = index;
    }
  }
  if (found < wanted.length) {
    return null;
  }

  /** @type {number[]} */
  const positions = [];
  for (let index = end; index >= 0 && found > 0; index -= 1) {
    if (letterAt(index) === wanted.charAt(found - 1)) {
      found -= 1;
      positions.unshift(index);
    }
  }

  let score = 0;
  for (const [order, position] of positions.entries()) {
    score += 1;
    if (order > 0 && positions[order - 1] === position - 1) {
      score += CONSECUTIVE_BONUS;
    }
    if (position === 0 || WORD_BREAKS.includes(text.charAt(position - 1))) {
      score += WORD_START_BONUS;
    }
  }
  return { score, positions };
}
