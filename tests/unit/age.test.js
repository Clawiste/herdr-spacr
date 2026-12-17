import { expect, test } from "bun:test";
import { age } from "../../mods/spacr/core/age.js";

test.each([
  [0, "now"],
  [59, "now"],
  [60, "1 min"],
  [3599, "59 min"],
  [3600, "1 h"],
  [86_399, "23 h"],
  [86_400, "1 d"],
  [59 * 86_400, "59 d"],
  [60 * 86_400, "2 mo"],
  [729 * 86_400, "24 mo"],
  [730 * 86_400, "2 y"],
])("%d seconds ago reads %s", (seconds, text) => {
  expect(age(seconds)).toBe(text);
});
