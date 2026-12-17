import { expect, test } from "bun:test";
import { fuzzyMatch } from "../../mods/spacr/core/fuzzy.js";

test("letters match in order, ignoring case, and report where", () => {
  expect(fuzzyMatch("FL", "fix/login")?.positions).toEqual([0, 4]);
  expect(fuzzyMatch("lf", "fix/login")).toBeNull();
  expect(fuzzyMatch("", "main")).toEqual({ score: 0, positions: [] });
});

test("the tightest run of letters wins over the first one found", () => {
  expect(fuzzyMatch("ab", "a-ab")?.positions).toEqual([2, 3]);
});

test("a run at the start of a word scores above scattered letters", () => {
  const word = fuzzyMatch("log", "fix/login");
  const scattered = fuzzyMatch("log", "blowing");
  expect(word?.score).toBeGreaterThan(scattered?.score ?? Infinity);
});
