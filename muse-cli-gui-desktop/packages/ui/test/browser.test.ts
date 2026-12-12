import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { activeBrowserTab, browserActivateTab, browserBack, browserCloseTab, browserForward, browserGo, browserNewTab, browserTabsBack, browserTabsGo, browserTabsSync, EMPTY_BROWSER_TAB, EMPTY_BROWSER_TABS, isSearchQuery, normalizeUrl, pageContextFromSnapshot, parseConsoleEntries } from "../src/model/browser.js";
import { treeButtonShowsTree } from "../src/components/files/FilesPanel.js";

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

describe("browser tabs", () => {
  it("reuses a lone blank tab for the first navigation, then appends new tabs", () => {
    const first = browserNewTab(EMPTY_BROWSER_TABS, "https://a.test/");
    assert.equal(first.tabs.length, 1, "no stub tab stranded");
    assert.equal(activeBrowserTab(first).current, "https://a.test/");
    const second = browserNewTab(first, "https://b.test/");
    assert.equal(second.tabs.length, 2);
    assert.equal(second.active, 1);
    assert.equal(activeBrowserTab(second).current, "https://b.test/");
    const blank = browserNewTab(second);
    assert.equal(blank.tabs.length, 3);
    assert.equal(activeBrowserTab(blank).current, null);
  });

  it("keeps history per tab and syncs only the active one", () => {
    let state = browserNewTab(EMPTY_BROWSER_TABS, "https://a.test/");
    state = browserNewTab(state, "https://b.test/");
    state = browserTabsSync(state, "https://b.test/docs");
    assert.equal(activeBrowserTab(state).current, "https://b.test/docs");
    assert.deepEqual(activeBrowserTab(state).back, [], "sync does not push history");
    state = browserTabsGo(state, "https://b.test/more");
    state = browserActivateTab(state, 0);
    assert.equal(activeBrowserTab(state).current, "https://a.test/", "the other tab kept its page");
    const back = browserTabsBack(browserActivateTab(state, 1));
    assert.equal(activeBrowserTab(back).current, "https://b.test/docs", "back stays inside its own tab");
  });

  it("closes tabs toward their neighbor and last-tab close leaves one blank tab", () => {
    let state = browserNewTab(EMPTY_BROWSER_TABS, "https://a.test/");
    state = browserNewTab(state, "https://b.test/");
    state = browserNewTab(state, "https://c.test/");
    const closedMiddle = browserCloseTab(state, 0);
    assert.equal(closedMiddle.tabs.length, 2);
    assert.equal(activeBrowserTab(closedMiddle).current, "https://c.test/", "closing before the active tab keeps it showing");
    const closedActive = browserCloseTab(state, 2);
    assert.equal(activeBrowserTab(closedActive).current, "https://b.test/");
    const oneLeft = browserCloseTab(closedActive, 1);
    const noneLeft = browserCloseTab(oneLeft, 0);
    assert.equal(noneLeft.tabs.length, 1);
    assert.equal(activeBrowserTab(noneLeft).current, null);
    assert.equal(browserCloseTab(state, 9), state, "out-of-range close is a no-op");
  });
});

describe("treeButtonShowsTree", () => {
  it("always shows the tree while browsing, whatever sat behind the browser", () => {
    assert.equal(treeButtonShowsTree(true, true), true, "tree was on behind the browser: clicking it returns to the tree, not the file");
    assert.equal(treeButtonShowsTree(true, false), true, "file was behind the browser: clicking it opens the tree");
  });

  it("toggles normally when not browsing", () => {
    assert.equal(treeButtonShowsTree(false, true), false, "tree showing: go back to the open file");
    assert.equal(treeButtonShowsTree(false, false), true, "file showing: open the tree");
  });
});
