/* Shows the custom picture only when its stored owner metadata matches the
   student currently signed in (reported by profile-photo.js). Fails closed:
   no owner, a different owner, or a legacy unbound picture shows nothing. */
(() => {
  let url;
  let ticket = 0;
  let settings = PortalSettings.normalize(null);
  let ownerHash = null;
  let ownerKnown = false;

  async function apply() {
    const request = ++ticket;
    parent.postMessage("cui-profile-photo-empty", "*");
    const img = document.getElementById("photo");
    if (!settings.customProfile || !ownerKnown || !ownerHash) {
      img.removeAttribute("src");
      return;
    }
    const record = await PortalMedia.getProfile(ownerHash).catch(() => null);
    if (request !== ticket) return;
    if (url) URL.revokeObjectURL(url);
    url = null;
    if (!record?.file) {
      img.removeAttribute("src");
      return;
    }
    url = URL.createObjectURL(record.file);
    img.onload = () => {
      if (request === ticket) parent.postMessage("cui-profile-photo-ready", "*");
    };
    img.onerror = () => {
      if (request === ticket) parent.postMessage("cui-profile-photo-empty", "*");
    };
    img.src = url;
  }

  addEventListener("message", (event) => {
    if (event.data?.type !== "cui-profile-photo-owner") return;
    ownerKnown = true;
    ownerHash =
      typeof event.data.ownerHash === "string" ? event.data.ownerHash : null;
    apply();
  });
  PortalSettings.subscribe((value) => {
    settings = value;
    apply();
  });
  PortalSettings.get().then((value) => {
    settings = value;
    apply();
    parent.postMessage("cui-profile-photo-owner-request", "*");
  });
  addEventListener("pagehide", () => {
    if (url) URL.revokeObjectURL(url);
  });
})();
