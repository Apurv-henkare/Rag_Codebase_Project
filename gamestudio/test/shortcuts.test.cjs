const test = require("node:test");
const assert = require("node:assert/strict");
const { shortcutTarget } = require("../main.js");

const key = (k, extra = {}) => ({ key: k, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, repeat: false, target: { tagName: "BODY" }, ...extra });

test("1 opens Investors, 2 opens Projects", () => {
  assert.equal(shortcutTarget(key("1")), "investors.html");
  assert.equal(shortcutTarget(key("2")), "projects.html");
});

test("other keys do nothing", () => {
  assert.equal(shortcutTarget(key("3")), null);
  assert.equal(shortcutTarget(key("a")), null);
});

test("with a modifier (browser tab switching) nothing happens", () => {
  for (const m of ["ctrlKey", "altKey", "metaKey"]) assert.equal(shortcutTarget(key("1", { [m]: true })), null, m);
});

test("a held key does not navigate again", () => {
  assert.equal(shortcutTarget(key("1", { repeat: true })), null);
});

test("typing in a field does not navigate", () => {
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) assert.equal(shortcutTarget(key("1", { target: { tagName } })), null, tagName);
  assert.equal(shortcutTarget(key("2", { target: { tagName: "DIV", isContentEditable: true } })), null);
});

test("an event with no target still works", () => {
  assert.equal(shortcutTarget(key("2", { target: null })), "projects.html");
});
