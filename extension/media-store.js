/* Local extension-origin IndexedDB; files never leave the device.
   The custom profile picture is stored per account, keyed by the owner's
   hashed enrollment (see identity.js), so one student's picture is never
   loaded into another student's portal on a shared browser. */
(() => {
  const open = () =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open("cui-portal-media", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("files");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

  async function run(mode, action) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("files", mode);
        const request = action(tx.objectStore("files"));
        tx.oncomplete = () => resolve(request?.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }

  const profileKey = (ownerHash) => {
    if (!/^[a-f0-9]{64}$/.test(ownerHash || ""))
      throw new Error("Profile picture needs a bound account");
    return `profile:${ownerHash}`;
  };
  const keyOf = (key) => {
    if (key !== "background") throw new Error("Invalid media key");
    return key;
  };

  globalThis.PortalMedia = {
    get: (key = "background") => run("readonly", (s) => s.get(keyOf(key))),
    put: (file, key = "background") =>
      run("readwrite", (s) => s.put(file, keyOf(key))),
    remove: (key = "background") =>
      run("readwrite", (s) => s.delete(keyOf(key))),

    // Profile picture, bound to one account. The record carries the owner
    // hash as metadata; readers must only display it for that owner.
    async getProfile(ownerHash) {
      if (!ownerHash) return null;
      const record = await run("readonly", (s) => s.get(profileKey(ownerHash)));
      if (!record?.file || record.ownerHash !== ownerHash) return null;
      return record;
    },
    putProfile: (file, ownerHash) =>
      run("readwrite", (s) =>
        s.put(
          { file, ownerHash, savedAt: Date.now(), kind: "profile-v2" },
          profileKey(ownerHash),
        ),
      ),
    removeProfile: (ownerHash) =>
      run("readwrite", (s) => s.delete(profileKey(ownerHash))),

    // Pre-binding versions stored one unbound picture under "profile".
    // It has no owner metadata, so it is never displayed; it only exists
    // so the customizer can prompt a re-upload and clean it up.
    hasLegacyProfile: async () =>
      Boolean(await run("readonly", (s) => s.get("profile"))),
    removeLegacyProfile: () => run("readwrite", (s) => s.delete("profile")),
    async removeAllProfiles() {
      const keys = await run("readonly", (s) => s.getAllKeys());
      for (const key of keys || [])
        if (key === "profile" || String(key).startsWith("profile:"))
          await run("readwrite", (s) => s.delete(key));
    },
  };
})();
