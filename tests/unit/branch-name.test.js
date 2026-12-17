import { expect, test } from "bun:test";
import { branchNameProblem } from "../../mods/spacr/core/branch-name.js";

test("names git accepts have no problem", () => {
  for (const name of ["main", "feat/export", "fix-1.2", "a@b", "@", "naïve/café"]) {
    expect(branchNameProblem(name)).toBeNull();
  }
});

test.each([
  ["", "it is empty"],
  ["HEAD", 'git keeps "HEAD" for itself'],
  ["-x", 'it starts with "-"'],
  ["a b", "it contains a space"],
  ["a~b", 'it contains "~"'],
  ["a:b", 'it contains ":"'],
  ["a\tb", "it contains a control character"],
  ["a..b", 'it contains ".."'],
  ["a//b", 'it contains "//"'],
  ["a@{b", 'it contains "@{"'],
  ["/a", 'it starts or ends with "/"'],
  ["a/", 'it starts or ends with "/"'],
  ["a.", 'it ends with "."'],
  ["a/.b", '".b" starts with "."'],
  ["a.lock/b", '"a.lock" ends with ".lock"'],
])("%p is refused because %s", (name, problem) => {
  expect(branchNameProblem(name)).toBe(problem);
});

test("the rules agree with git's own check", async () => {
  for (const name of [
    "main",
    "feat/export",
    "a@b",
    "HEAD",
    "-x",
    "a b",
    "a..b",
    "a//b",
    "a@{b",
    "/a",
    "a/",
    "a.",
    "a/.b",
    "a.lock/b",
    "@",
  ]) {
    const child = Bun.spawn(["git", "check-ref-format", "--branch", name], { stdout: "ignore", stderr: "ignore" });
    expect({ name, accepted: (await child.exited) === 0 }).toEqual({ name, accepted: branchNameProblem(name) === null });
  }
});
