// Update files: what is signed, and how it is checked.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';

export const sha256 = (x) => createHash('sha256').update(x).digest('hex');

/** The exact bytes that get signed. Field order is part of the protocol. */
export const signedText = (r) => JSON.stringify(['midair-1', r.app, r.from, r.to, r.live, r.file, r.hash, r.build ?? null, r.buildHash ?? null]);

export function newKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}
export const signRelease = (r, pem) => sign(null, Buffer.from(signedText(r)), createPrivateKey(pem)).toString('base64');
export function checkRelease(r, publicKey) {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' });
    return verify(null, Buffer.from(signedText(r)), key, Buffer.from(r.sig, 'base64'));
  } catch { return false; }
}
