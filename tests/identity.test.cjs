const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "extension", "identity.js"),
  "utf8",
);
const sandbox = { console, crypto, TextEncoder };
vm.createContext(sandbox);
vm.runInContext(source, sandbox);
const { PortalIdentity } = sandbox;

test("enrollment is normalized from student-details text", () => {
  assert.equal(
    PortalIdentity.normalizeEnrollment("Enrollment CIIT/FA23 - BSE - 123/ATD"),
    "FA23-BSE-123",
  );
  assert.equal(PortalIdentity.normalizeEnrollment("no enrollment here"), null);
});

test("different students get different owner hashes", async () => {
  const a = await PortalIdentity.hash("FA23-BSE-123");
  const b = await PortalIdentity.hash("FA23-BSE-124");
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.notEqual(a, b);
  // Same student, same hash: their picture loads again when they return.
  assert.equal(a, await PortalIdentity.hash("FA23-BSE-123"));
  // The stored hash does not contain the enrollment itself.
  assert.ok(!a.includes("FA23"));
});

test("detect prefers enrollment, falls back to original photo path", () => {
  const doc = (map) => ({ querySelector: (s) => map[s] || null });
  assert.equal(
    PortalIdentity.detect(
      doc({ "#divStudentDetails": { textContent: "FA22-BCS-045" } }),
    ),
    "FA22-BCS-045",
  );
  assert.equal(
    PortalIdentity.detect(
      doc({
        "#divStudentDetails #stImg": {
          getAttribute: () => "photos/student-9.jpg?v=2",
        },
      }),
    ),
    "photo:photos/student-9.jpg",
  );
  assert.equal(PortalIdentity.detect(doc({})), null);
});
