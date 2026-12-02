import { SECRET_BYTES } from '@shared/auth';

/** base64url without padding (RFC 4648 section 5), as the API expects for secrets and tokens. */
export function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A new request secret: 32 random bytes from the platform CSPRNG, base64url (43 characters). */
export function newRequestSecret(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(SECRET_BYTES)));
}

/** SHA-256 of the text (UTF-8), lowercase hex: what the API stores for the request secret. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
