import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseDraftFiles, snapshotFiles, toPreview, withDataPreview, type PendingFile } from "../src/components/composer/attachments.js";

const file = (over: Partial<PendingFile> = {}): PendingFile => ({
  id: "f1",
  name: "shot.png",
  mediaType: "image/png",
  kind: "image",
  url: "blob:preview",
  base64: "AAAB",
  size: 3,
  ...over,
});

describe("draft file snapshots", () => {
  it("round-trips the tray through JSON", () => {
    const snapshots = snapshotFiles([file(), file({ id: "f2", name: "notes.pdf", mediaType: "application/pdf", kind: "file", url: null })]);
    assert.ok(snapshots);
    assert.deepEqual(parseDraftFiles(JSON.stringify(snapshots)), [
      { name: "shot.png", mediaType: "image/png", kind: "image", base64: "AAAB" },
      { name: "notes.pdf", mediaType: "application/pdf", kind: "file", base64: "AAAB" },
    ]);
  });

  it("refuses oversized trays instead of a partial snapshot", () => {
    assert.equal(snapshotFiles([file({ base64: "x".repeat(2_000_000) })]), null);
  });

  it("rejects anything that is not a file list", () => {
    assert.equal(parseDraftFiles("not json"), null);
    assert.equal(parseDraftFiles('{"a":1}'), null);
    assert.equal(parseDraftFiles(JSON.stringify([{ name: "x" }])), null);
    assert.equal(parseDraftFiles(JSON.stringify([{ name: "x", mediaType: "image/png", kind: "video", base64: "AA" }])), null);
    assert.deepEqual(parseDraftFiles("[]"), []);
  });
});

describe("echo previews", () => {
  it("carries image bytes as a data URL, not the tray's revocable blob URL", () => {
    assert.deepEqual(toPreview(file()), {
      name: "shot.png",
      mediaType: "image/png",
      kind: "image",
      url: "data:image/png;base64,AAAB",
    });
    assert.equal(withDataPreview(file()).url, "data:image/png;base64,AAAB");
  });

  it("leaves non-image previews untouched", () => {
    const other = file({ name: "notes.pdf", mediaType: "application/pdf", kind: "file", url: null });
    assert.equal(toPreview(other).url, null);
    assert.equal(withDataPreview(other).url, null);
  });
});
