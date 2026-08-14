// node src/utils/urlUtils.test.mjs
// Copy of toUrl in urlUtils.ts — a .mjs can't import the .ts. Keep in sync.
import assert from "node:assert/strict";

const toUrl = (v) => {
  const s = v.trim();
  if (/^[a-z][\w+.-]*:\/\//i.test(s)) return s;
  if (/^localhost(:\d+)?([/?#]|$)/.test(s)) return `http://${s}`;
  if (!/\s/.test(s) && s.includes(".")) return `https://${s}`;
  return `https://www.google.com/search?q=${encodeURIComponent(s)}`;
};

assert.equal(toUrl("https://github.com/a/b"), "https://github.com/a/b", "schemed passes through");
assert.equal(toUrl("  https://github.com  "), "https://github.com", "trimmed");
assert.equal(toUrl("file:///tmp/x.html"), "file:///tmp/x.html");

assert.equal(toUrl("github.com"), "https://github.com", "bare host gets https");
assert.equal(toUrl("github.com/a/pull/4"), "https://github.com/a/pull/4");
assert.equal(toUrl("192.168.1.9:8080"), "https://192.168.1.9:8080");

// Dev servers are http; "localhost:3000" also has no dot, so it must be caught
// before the has-a-dot test or it would fall through to search.
assert.equal(toUrl("localhost"), "http://localhost");
assert.equal(toUrl("localhost:5173"), "http://localhost:5173");
assert.equal(toUrl("localhost:5173/foo"), "http://localhost:5173/foo");
assert.equal(toUrl("localhostel.com"), "https://localhostel.com", "prefix match only");

const q = (s) => `https://www.google.com/search?q=${encodeURIComponent(s)}`;
assert.equal(toUrl("foo bar"), q("foo bar"), "a space is never a URL");
assert.equal(toUrl("hello"), q("hello"), "no dot, not localhost");
assert.equal(toUrl("what is 2.5 kg"), q("what is 2.5 kg"), "a dot inside a query still searches");
assert.equal(toUrl(""), q(""));
