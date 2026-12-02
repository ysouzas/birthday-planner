import { base64Url, newRequestSecret, sha256Hex } from '@core/request-secret';

describe('request secret', () => {
  it('is 32 random bytes in base64url (43 characters, no padding)', () => {
    const a = newRequestSecret();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newRequestSecret()).not.toBe(a);
  });

  it('encodes base64url without + / or =', () => {
    expect(base64Url(new Uint8Array([251, 255, 191]))).toBe('-_-_');
    expect(base64Url(new Uint8Array([1]))).toBe('AQ');
  });

  it('hashes with SHA-256 to lowercase hex', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
