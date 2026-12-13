const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "extension", "settings.js"),
  "utf8",
);
const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext(source, sandbox);
const { PortalSettings } = sandbox;

test("defaults are the documented ComsatsHub look", () => {
  const value = PortalSettings.normalize(null);
  assert.equal(value.enabled, true);
  assert.equal(value.theme, "light");
  assert.equal(value.accent, "hub");
  assert.equal(value.buttonRadius, 10);
});

test("unknown enum values fall back to defaults", () => {
  const value = PortalSettings.normalize({ theme: "neon", accent: "pink" });
  assert.equal(value.theme, "light");
  assert.equal(value.accent, "hub");
});

test("numeric settings are clamped to their safe range", () => {
  const value = PortalSettings.normalize({ fontSize: 99, radius: -5 });
  assert.equal(value.fontSize, 20);
  assert.equal(value.radius, 0);
});

test("only valid hex colors survive normalization", () => {
  const value = PortalSettings.normalize({
    colors: { text: "#AABBCC", muted: "red", bogus: "#123456" },
  });
  assert.equal(value.colors.text, "#aabbcc");
  assert.equal(value.colors.muted, undefined);
  assert.equal(value.colors.bogus, undefined);
});
