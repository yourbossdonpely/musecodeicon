import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { browserBack, browserForward, browserGo, EMPTY_BROWSER_TAB, isSearchQuery, normalizeUrl, pageContextFromSnapshot, parseConsoleEntries } from "../src/model/browser.js";

describe("normalizeUrl", () => {
  it("adds https and trims", () => {
    assert.equal(normalizeUrl("  example.com/a  "), "https://example.com/a");
    assert.equal(normalizeUrl("http://example.com/"), "http://example.com/");
    assert.equal(normalizeUrl("HTTP://EXAMPLE.COM/"), "HTTP://EXAMPLE.COM/");
  });
});

describe("isSearchQuery", () => {
  it("treats sentences as queries and hosts as addresses", () => {
    assert.equal(isSearchQuery("howdoesealswork"), true);
    assert.equal(isSearchQuery("how do seals work"), true);
    assert.equal(isSearchQuery(""), true);
    assert.equal(isSearchQuery("example.com"), false);
    assert.equal(isSearchQuery("example.com/a b"), true);
    assert.equal(isSearchQuery("https://example.com/a"), false);
    assert.equal(isSearchQuery("localhost:3000/x"), false);
    assert.equal(isSearchQuery("justaword"), true);
    assert.equal(isSearchQuery(".com"), true);
  });
});

describe("browser history", () => {
  it("navigates, goes back and forward, and clears forward on new pages", () => {
    const one = browserGo(EMPTY_BROWSER_TAB, "https://a.test/");
    assert.deepEqual(one, { current: "https://a.test/", back: [], fwd: [] });
    const two = browserGo(one, "https://b.test/");
    assert.deepEqual(two.back, ["https://a.test/"]);
    assert.equal(two, browserGo(two, "https://b.test/"));
    const back = browserBack(two);
    assert.equal(back.current, "https://a.test/");
    assert.deepEqual(back.fwd, ["https://b.test/"]);
    assert.equal(back, browserBack(back));
    const fwd = browserForward(back);
    assert.equal(fwd.current, "https://b.test/");
    assert.deepEqual(fwd.fwd, []);
    const diverted = browserGo(back, "https://c.test/");
    assert.deepEqual(diverted.fwd, []);
    assert.deepEqual(diverted.back, ["https://a.test/"]);
  });

  it("caps history growth", () => {
    let state = EMPTY_BROWSER_TAB;
    for (let i = 0; i < 60; i++) {
      state = browserGo(state, `https://x.test/${i}`);
    }
    assert.equal(state.back.length, 50);
  });
});

describe("pageContextFromSnapshot", () => {
  it("renders title, headings, links and text, and skips malformed parts", () => {
    const context = pageContextFromSnapshot(
      JSON.stringify({
        title: "Example",
        headings: ["First", "", 7],
        links: [{ text: "Docs", href: "https://example.com/docs" }, { text: "Broken" }, 9],
        text: "Hello there.",
      }),
    );
    assert.ok(context?.includes("Title: Example"));
    assert.ok(context?.includes("# First"));
    assert.ok(!context?.includes("# 7"));
    assert.ok(context?.includes("- Docs (https://example.com/docs)"));
    assert.ok(!context?.includes("Broken"));
    assert.ok(context?.includes("Hello there."));
  });

  it("reads anything unparseable or empty as no context", () => {
    assert.equal(pageContextFromSnapshot("not json"), null);
    assert.equal(pageContextFromSnapshot("[]"), null);
    assert.equal(pageContextFromSnapshot(JSON.stringify({ title: "", text: "  " })), null);
  });
});

describe("parseConsoleEntries", () => {
  it("keeps level and text, coercing unknown levels to log", () => {
    assert.deepEqual(
      parseConsoleEntries(JSON.stringify([
        { level: "log", text: "hello" },
        { level: "warn", text: "careful" },
        { level: "error", text: "boom" },
        { level: "debug", text: "other" },
        { level: "error" },
        "junk",
        { text: 42 },
      ])),
      [
        { level: "log", text: "hello" },
        { level: "warn", text: "careful" },
        { level: "error", text: "boom" },
        { level: "log", text: "other" },
      ],
    );
  });

  it("reads anything unparseable or non-array as no entries", () => {
    assert.deepEqual(parseConsoleEntries("not json"), []);
    assert.deepEqual(parseConsoleEntries("{}"), []);
    assert.deepEqual(parseConsoleEntries("[]"), []);
  });
});
