// Client-side AES-GCM encryption for sensitive journal notes at rest.
// shortcut: key stored in IndexedDB/localStorage per device; upgrade to passphrase-derived PBKDF2 when cloud sync is enabled.
const KEY_STORAGE = 'cigma_enc_key_v1';

async function getOrCreateKey(): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const saved = localStorage.getItem(KEY_STORAGE);
  if (saved) {
    const raw = Uint8Array.from(atob(saved), (c) => c.charCodeAt(0));
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
  }
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const exported = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  localStorage.setItem(KEY_STORAGE, btoa(String.fromCharCode(...exported)));
  return key;
}

export async function encryptText(plain: string): Promise<string> {
  if (!plain) return '';
  const key = await getOrCreateKey();
  if (!key) return plain;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plain);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded));
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv);
  combined.set(cipher, iv.length);
  return 'enc:' + btoa(String.fromCharCode(...combined));
}

export async function decryptText(value: string): Promise<string> {
  if (!value || !value.startsWith('enc:')) return value;
  const key = await getOrCreateKey();
  if (!key) return value;
  try {
    const bytes = Uint8Array.from(atob(value.slice(4)), (c) => c.charCodeAt(0));
    const iv = bytes.slice(0, 12);
    const cipher = bytes.slice(12);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    return new TextDecoder().decode(plain);
  } catch {
    return '';
  }
}
