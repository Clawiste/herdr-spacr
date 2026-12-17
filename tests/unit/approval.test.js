import { expect, test } from "bun:test";
import { approvalOf, approvalsText, changedLines, fingerprint, parseApprovals } from "../../mods/spacr/core/approval.js";

/**
 * @param {Partial<import("../../mods/spacr/core/approval.js").Approval>} approval
 * @returns {import("../../mods/spacr/core/approval.js").Approval}
 */
function approvalOfText(approval) {
  const text = approval.text ?? "{}";
  return { machine: null, path: "/w/app/.spacr.json", sha256: fingerprint(text), approvedAt: Date.UTC(2026, 11, 1), text, ...approval };
}

test("the fingerprint is the SHA-256 of the text as UTF-8", () => {
  expect(fingerprint("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  expect(fingerprint("é")).toBe(new Bun.CryptoHasher("sha256").update("é").digest("hex"));
  expect(fingerprint("a")).not.toBe(fingerprint("a\n"));
});

test("approvals are written newest first, one per file and machine, and read back as written", () => {
  const first = approvalOfText({ text: "{ }" });
  const other = approvalOfText({ machine: "nas", text: "{\n}" });
  const again = approvalOfText({ text: '{ "version": 1 }', approvedAt: Date.UTC(2026, 11, 2) });
  const text = approvalsText(parseApprovals(approvalsText(parseApprovals(approvalsText([], first)), other)), again);
  expect(JSON.parse(text)).toEqual({
    version: 1,
    approvals: [
      { machine: "", path: "/w/app/.spacr.json", sha256: again.sha256, approved_at: "2026-12-02T00:00:00.000Z", text: '{ "version": 1 }' },
      { machine: "nas", path: "/w/app/.spacr.json", sha256: other.sha256, approved_at: "2026-12-01T00:00:00.000Z", text: "{\n}" },
    ],
  });
  expect(parseApprovals(text)).toEqual([again, other]);
  expect(approvalOf(parseApprovals(text), "nas", "/w/app/.spacr.json")).toEqual(other);
  expect(approvalOf(parseApprovals(text), "box", "/w/app/.spacr.json")).toBeNull();
});

test("a file that is not what spacr writes holds no approvals, and an entry that isn't is left out", () => {
  expect(parseApprovals(null)).toEqual([]);
  expect(parseApprovals("{")).toEqual([]);
  expect(parseApprovals(JSON.stringify({ version: 2, approvals: [] }))).toEqual([]);
  const good = approvalOfText({});
  const text = JSON.stringify({
    version: 1,
    approvals: [
      { machine: "", path: good.path, sha256: good.sha256, approved_at: "2026-12-01T00:00:00.000Z", text: good.text },
      { machine: "", path: good.path, sha256: good.sha256, approved_at: "yesterday", text: good.text },
      { machine: null, path: good.path, sha256: good.sha256, approved_at: "2026-12-01T00:00:00.000Z", text: good.text },
      "nope",
    ],
  });
  expect(parseApprovals(text)).toEqual([good]);
});

test("the oldest approvals are dropped once the file would pass 512 KiB, the newest always kept", () => {
  const big = "x".repeat(200 * 1024);
  let text = approvalsText([], approvalOfText({ path: "/a", text: big }));
  for (const path of ["/b", "/c", "/d"]) {
    text = approvalsText(parseApprovals(text), approvalOfText({ path, text: big }));
  }
  expect(parseApprovals(text).map(({ path }) => path)).toEqual(["/d", "/c"]);
  const huge = approvalOfText({ path: "/e", text: "y".repeat(600 * 1024) });
  expect(parseApprovals(approvalsText(parseApprovals(text), huge)).map(({ path }) => path)).toEqual(["/e"]);
});

test("the lines changed since the approved text are marked, and only those", () => {
  expect(changedLines("a\nb\nc\nd", "a\nB\nc\nd\ne")).toEqual([false, true, false, false, true]);
  expect(changedLines("a\nb\nc", "c\nb\na").filter(Boolean)).toHaveLength(2);
  expect(changedLines("", "")).toEqual([false]);
  expect(changedLines("same", "same")).toEqual([false]);
});
