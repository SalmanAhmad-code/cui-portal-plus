/* Decorative local replacement only. Original photo URL and handlers are retained.
   The custom picture is bound to the signed-in account: this script detects
   who is signed in, remembers only their hashed enrollment, and tells the
   photo frame which owner's picture it may show. Another student signing in
   on the same browser therefore keeps their own university photo. */
(() => {
  const base = globalThis.chrome?.runtime?.id
    ? chrome.runtime.getURL("")
    : new URL(".", document.currentScript.src).href;
  const records = new Set();
  let settings = PortalSettings.normalize(null);
  let pending = false;
  let ownerHash = null;
  let ownerCheckedFor = null;

  async function refreshOwner() {
    const identity = PortalIdentity.detect(document);
    if (identity === ownerCheckedFor) return;
    ownerCheckedFor = identity;
    ownerHash = identity ? await PortalIdentity.hash(identity) : null;
    if (ownerHash) PortalIdentity.remember(ownerHash).catch(() => {});
    for (const record of records) sendOwner(record);
  }

  function sendOwner(record) {
    record.frame.contentWindow?.postMessage(
      { type: "cui-profile-photo-owner", ownerHash },
      new URL(record.frame.src).origin,
    );
  }

  function clear(record) {
    record.frame.remove();
    record.photo.classList.remove("cp-original-photo");
    if (record.wrap.parentNode) record.wrap.replaceWith(record.photo);
    records.delete(record);
  }

  function apply() {
    pending = false;
    refreshOwner();
    const blocked =
      /^(Just a moment|Attention Required)/i.test(document.title) ||
      document.querySelector("#challenge-running,#challenge-stage,.cf-turnstile");
    for (const record of [...records])
      if (!settings.enabled || !settings.customProfile || blocked || !record.wrap.isConnected)
        clear(record);
    if (!settings.enabled || !settings.customProfile || blocked) return;
    for (const photo of document.querySelectorAll("#divStudentDetails #stImg")) {
      if ([...records].some((r) => r.photo === photo)) continue;
      const wrap = document.createElement("span");
      wrap.className = "cp-photo-wrap";
      photo.before(wrap);
      wrap.append(photo);
      photo.classList.add("cp-original-photo");
      const frame = document.createElement("iframe");
      frame.src = base + "profile-photo.html";
      frame.className = "cp-custom-photo";
      frame.title = "Custom profile picture";
      frame.tabIndex = -1;
      frame.setAttribute("aria-hidden", "true");
      frame.addEventListener("load", () => sendOwner(record));
      wrap.append(frame);
      const record = { photo, wrap, frame };
      records.add(record);
    }
  }

  function schedule() {
    if (!pending) {
      pending = true;
      requestAnimationFrame(apply);
    }
  }

  addEventListener("message", (event) => {
    for (const record of records)
      if (event.source === record.frame.contentWindow) {
        if (event.data === "cui-profile-photo-ready")
          record.wrap.classList.add("cp-photo-ready");
        else if (event.data === "cui-profile-photo-empty")
          record.wrap.classList.remove("cp-photo-ready");
        else if (event.data === "cui-profile-photo-owner-request")
          sendOwner(record);
      }
  });
  PortalSettings.subscribe((value) => {
    settings = value;
    schedule();
  });
  PortalSettings.get().then((value) => {
    settings = value;
    schedule();
  });
  function start() {
    new MutationObserver(schedule).observe(document.body, {
      childList: true,
      subtree: true,
    });
    schedule();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
