// The invitation key is the part of the link after "#". Browsers never send that
// part to a server. Two independent values are derived from it: the key that
// decrypts the participant list, and the token the Google Sheet script checks.
const enc = new TextEncoder();
const sha256 = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
const toB64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const aesKey = async (key, use) =>
  crypto.subtle.importKey('raw', await sha256(`tcz-list:${key}`), 'AES-GCM', false, [use]);

export const newKey = () =>
  toB64(crypto.getRandomValues(new Uint8Array(18))).replaceAll('+', '-').replaceAll('/', '_');

export const apiToken = async (key) =>
  Array.from(await sha256(`tcz-api:${key}`), (b) => b.toString(16).padStart(2, '0')).join('');

export async function encryptNames(names, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key, 'encrypt'), enc.encode(JSON.stringify(names)));
  return { iv: toB64(iv), data: toB64(new Uint8Array(data)) };
}

/** Throws when the key is wrong. */
export async function decryptNames({ iv, data }, key) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, await aesKey(key, 'decrypt'), fromB64(data));
  return JSON.parse(new TextDecoder().decode(plain));
}
