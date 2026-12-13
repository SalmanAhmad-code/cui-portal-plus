/* Account binding for the custom profile picture.
   The enrollment number itself is never stored: only a salted SHA-256 hash,
   kept locally, so a picture saved by one student is not shown to another
   student who signs in on the same browser. */
(() => {
  "use strict";
  const KEY = "cuiPortalPlusOwner";
  const SALT = "cui-portal-plus-owner-v1:";
  const extension = Boolean(
    globalThis.chrome?.runtime?.id && globalThis.chrome?.storage?.local,
  );

  function normalizeEnrollment(text) {
    const match = String(text || "")
      .toUpperCase()
      .match(/\b(?:FA|SP)\d{2}\s*-\s*[A-Z]{2,6}\s*-\s*\d{1,4}\b/);
    return match ? match[0].replace(/\s+/g, "") : null;
  }

  async function hash(value) {
    const bytes = new TextEncoder().encode(SALT + value);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }

  // Identity of the signed-in student, from the page the extension already
  // restyles. Enrollment text first; the original photo path as a fallback.
  function detect(doc) {
    for (const selector of ["#divStudentDetails", "#profile-links", "#sidebar"]) {
      const enrollment = normalizeEnrollment(doc.querySelector(selector)?.textContent);
      if (enrollment) return enrollment;
    }
    const photo = doc.querySelector("#divStudentDetails #stImg");
    const src = photo?.getAttribute("src")?.split(/[?#]/)[0]?.trim();
    return src ? `photo:${src}` : null;
  }

  async function ownerHash(doc) {
    const identity = detect(doc);
    return identity ? hash(identity) : null;
  }

  async function remember(value) {
    if (!value) return;
    if (extension) await chrome.storage.local.set({ [KEY]: value });
    else {
      try {
        localStorage.setItem(KEY, value);
      } catch {}
    }
  }

  async function current() {
    if (extension) {
      const stored = await chrome.storage.local.get(KEY);
      return typeof stored[KEY] === "string" ? stored[KEY] : null;
    }
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  }

  globalThis.PortalIdentity = Object.freeze({
    normalizeEnrollment,
    hash,
    detect,
    ownerHash,
    remember,
    current,
  });
})();
