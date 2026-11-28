/* Quillix Note note locking: PBKDF2 -> AES-GCM. Exposes global Vault. */
const Vault = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const b64 = u8 => { let s = ''; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function deriveKey(password, salt) {
    const km = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, km,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encryptBytes(key, bytes) {
    const iv = rnd(12);
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    return { iv, data };
  }
  const decryptBytes = (key, iv, data) => crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);

  /* New lock for a password. Returns { key, lock } where lock is safe to store/sync. */
  async function createLock(password) {
    const salt = rnd(16);
    const key = await deriveKey(password, salt);
    const e = await encryptBytes(key, enc.encode('quillix-ok'));
    return { key, lock: { salt: b64(salt), iv: b64(e.iv), check: b64(e.data), v: 2 } };
  }
  /* Returns the key when the password is right, otherwise null. */
  async function unlock(password, lock) {
    try {
      const key = await deriveKey(password, unb64(lock.salt));
      const out = await decryptBytes(key, unb64(lock.iv), unb64(lock.check));
      const s = dec.decode(out);
      return s === 'quillix-ok' || (!lock.v && s === 'inkpad-ok') ? key : null;   // locks made before the rename are upgraded by upgradeLock
    } catch (e) { return null; }
  }
  /* A lock made before the InkPad -> Quillix rename: rewrite its check with the new marker (same password and salt). Returns true if changed. */
  async function upgradeLock(key, lock) {
    if (!lock || lock.v) return false;
    const e = await encryptBytes(key, enc.encode('quillix-ok'));
    lock.iv = b64(e.iv); lock.check = b64(e.data); lock.v = 2; return true;
  }
  async function encryptJSON(key, obj) {
    const e = await encryptBytes(key, enc.encode(JSON.stringify(obj)));
    return { iv: b64(e.iv), data: b64(e.data) };
  }
  async function decryptJSON(key, c) {
    return JSON.parse(dec.decode(await decryptBytes(key, unb64(c.iv), unb64(c.data))));
  }
  return { createLock, unlock, upgradeLock, encryptJSON, decryptJSON, encryptBytes, decryptBytes, b64, unb64 };
})();
