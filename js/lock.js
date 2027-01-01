// App lock: a PIN, plus fingerprint / Face ID / Windows Hello where available.
// This stops someone who picks up your unlocked phone. It does not encrypt the data.
import { kvGet, kvSet } from './db.js';
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function hash(pin, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 310000 }, k, 256));
}
export const get = () => kvGet('lock');
export async function setPin(pin) { const salt = crypto.getRandomValues(new Uint8Array(16)); await kvSet('lock', { salt: b64(salt), hash: await hash(pin, salt), fails: 0, until: 0 }); }
export const remove = () => kvSet('lock', undefined);
export async function tryPin(pin) {
  const l = await get();
  if (Date.now() < l.until) return { ok: false, wait: Math.ceil((l.until - Date.now()) / 1000) };
  if (await hash(pin, un64(l.salt)) === l.hash) { await kvSet('lock', { ...l, fails: 0, until: 0 }); return { ok: true }; }
  const fails = l.fails + 1, wait = fails >= 5 ? Math.min(30 * 2 ** (fails - 5), 3600) : 0;
  await kvSet('lock', { ...l, fails, until: Date.now() + wait * 1000 });
  return { ok: false, wait };
}
export const bioAvailable = async () => !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
const rnd = () => crypto.getRandomValues(new Uint8Array(32));
export async function addBio(name) {
  const c = await navigator.credentials.create({ publicKey: { challenge: rnd(), rp: { name }, user: { id: rnd(), name, displayName: name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' }, timeout: 60000 } });
  await kvSet('lock', { ...await get(), cred: b64(c.rawId) });
}
export async function removeBio() { const { cred, ...l } = await get(); await kvSet('lock', l); }
export async function tryBio() {
  const l = await get();
  const a = await navigator.credentials.get({ publicKey: { challenge: rnd(), allowCredentials: [{ type: 'public-key', id: un64(l.cred), transports: ['internal'] }], userVerification: 'required', timeout: 60000 } });
  return !!(new Uint8Array(a.response.authenticatorData)[32] & 4); // the "user verified" bit
}
