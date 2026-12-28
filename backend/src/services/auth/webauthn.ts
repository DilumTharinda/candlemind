import type { Env } from "../../types/env";

export const WEBAUTHN_CHALLENGE_TTL_SECONDS = 5 * 60; // 5 minutes

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateWebAuthnChallenge(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return base64UrlEncode(bytes);
}

export function resolveRpContext(
  requestUrl: string,
  env?: Env
): { rpId: string; expectedOrigins: string[] } {
  const origins = new Set<string>();
  const reqOrigin = new URL(requestUrl).origin;
  origins.add(reqOrigin);

  if (env?.FRONTEND_URL) {
    try {
      const fe = new URL(env.FRONTEND_URL);
      origins.add(fe.origin);
      return {
        rpId: fe.hostname,
        expectedOrigins: Array.from(origins),
      };
    } catch {
      // fall through
    }
  }

  if (env?.CORS_ORIGINS) {
    for (const raw of env.CORS_ORIGINS.split(",")) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      try {
        origins.add(new URL(trimmed).origin);
      } catch {
        // ignore invalid origin
      }
    }
  }

  const primary = Array.from(origins)[0] ?? reqOrigin;
  return {
    rpId: new URL(primary).hostname,
    expectedOrigins: Array.from(origins),
  };
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Converts an ASN.1 DER encoded ECDSA signature (from WebAuthn ES256) into
 * fixed 64-byte IEEE P1363 format (`r || s`) expected by Web Crypto `subtle.verify`.
 */
export function derToP1363(der: Uint8Array, componentSize = 32): Uint8Array {
  // Already raw P1363?
  if (der.length === componentSize * 2 && der[0] !== 0x30) {
    return der;
  }
  let offset = 0;
  if (der[offset++] !== 0x30) {
    throw new Error("Invalid DER signature sequence.");
  }
  let seqLen = der[offset++];
  if (seqLen & 0x80) {
    const lenBytes = seqLen & 0x7f;
    seqLen = 0;
    for (let i = 0; i < lenBytes; i++) {
      seqLen = (seqLen << 8) | der[offset++];
    }
  }
  if (der[offset++] !== 0x02) {
    throw new Error("Invalid DER signature r integer.");
  }
  const rLen = der[offset++];
  let r = der.slice(offset, offset + rLen);
  offset += rLen;

  if (der[offset++] !== 0x02) {
    throw new Error("Invalid DER signature s integer.");
  }
  const sLen = der[offset++];
  let s = der.slice(offset, offset + sLen);

  while (r.length > componentSize && r[0] === 0) r = r.slice(1);
  while (s.length > componentSize && s[0] === 0) s = s.slice(1);

  if (r.length > componentSize || s.length > componentSize) {
    throw new Error("ECDSA signature component exceeds expected length.");
  }

  const out = new Uint8Array(componentSize * 2);
  out.set(r, componentSize - r.length);
  out.set(s, componentSize * 2 - s.length);
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

async function importPasskeyPublicKey(
  publicKeySpkiBase64Url: string,
  algorithm: number
): Promise<CryptoKey> {
  const keyBytes = base64UrlDecode(publicKeySpkiBase64Url);
  const keyBuf = toArrayBuffer(keyBytes);
  if (algorithm === -7) {
    return crypto.subtle.importKey(
      "spki",
      keyBuf,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"]
    );
  }
  if (algorithm === -257) {
    return crypto.subtle.importKey(
      "spki",
      keyBuf,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
  }
  throw new Error(`Unsupported passkey algorithm: ${algorithm}`);
}

interface ParsedClientData {
  type: string;
  challenge: string;
  origin: string;
  crossOrigin?: boolean;
}

function parseAndVerifyClientData(params: {
  clientDataJSON: string;
  expectedType: "webauthn.create" | "webauthn.get";
  expectedChallenge: string;
  expectedOrigins: string[];
}): Uint8Array {
  const bytes = base64UrlDecode(params.clientDataJSON);
  let parsed: ParsedClientData;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes)) as ParsedClientData;
  } catch {
    throw new Error("Invalid WebAuthn clientDataJSON.");
  }
  if (parsed.type !== params.expectedType) {
    throw new Error("Unexpected WebAuthn ceremony type.");
  }
  if (parsed.challenge !== params.expectedChallenge) {
    throw new Error("WebAuthn challenge mismatch.");
  }
  if (!params.expectedOrigins.includes(parsed.origin)) {
    throw new Error("WebAuthn origin is not allowed.");
  }
  return bytes;
}

async function parseAndVerifyAuthenticatorData(params: {
  authenticatorData: string;
  expectedRpId: string;
}): Promise<{
  bytes: Uint8Array;
  flags: number;
  counter: number;
  backedUp: boolean;
}> {
  const bytes = base64UrlDecode(params.authenticatorData);
  if (bytes.length < 37) {
    throw new Error("Invalid WebAuthn authenticatorData length.");
  }
  const rpIdHash = bytes.slice(0, 32);
  const expectedRpIdHash = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(params.expectedRpId)
    )
  );
  if (!constantTimeEqual(rpIdHash, expectedRpIdHash)) {
    throw new Error("WebAuthn RP ID mismatch.");
  }
  const flags = bytes[32];
  const userPresent = (flags & 0x01) !== 0;
  if (!userPresent) {
    throw new Error("Passkey user presence check failed.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const counter = view.getUint32(33, false);
  const backedUp = (flags & 0x10) !== 0;
  return { bytes, flags, counter, backedUp };
}

export async function verifyPasskeyRegistration(params: {
  clientDataJSON: string;
  authenticatorData: string;
  publicKeySpki: string;
  publicKeyAlgorithm: number;
  expectedChallenge: string;
  expectedOrigins: string[];
  expectedRpId: string;
}): Promise<{ counter: number; backedUp: boolean }> {
  parseAndVerifyClientData({
    clientDataJSON: params.clientDataJSON,
    expectedType: "webauthn.create",
    expectedChallenge: params.expectedChallenge,
    expectedOrigins: params.expectedOrigins,
  });

  const authData = await parseAndVerifyAuthenticatorData({
    authenticatorData: params.authenticatorData,
    expectedRpId: params.expectedRpId,
  });

  // Verify public key imports cleanly as ES256 or RS256 SPKI
  await importPasskeyPublicKey(params.publicKeySpki, params.publicKeyAlgorithm);

  return {
    counter: authData.counter,
    backedUp: authData.backedUp,
  };
}

export async function verifyPasskeyAssertion(params: {
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
  publicKeySpki: string;
  publicKeyAlgorithm: number;
  storedCounter: number;
  expectedChallenge: string;
  expectedOrigins: string[];
  expectedRpId: string;
}): Promise<{ newCounter: number }> {
  const clientDataBytes = parseAndVerifyClientData({
    clientDataJSON: params.clientDataJSON,
    expectedType: "webauthn.get",
    expectedChallenge: params.expectedChallenge,
    expectedOrigins: params.expectedOrigins,
  });

  const authData = await parseAndVerifyAuthenticatorData({
    authenticatorData: params.authenticatorData,
    expectedRpId: params.expectedRpId,
  });

  const clientDataHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", toArrayBuffer(clientDataBytes))
  );
  const signedBytes = new Uint8Array(
    authData.bytes.length + clientDataHash.length
  );
  signedBytes.set(authData.bytes, 0);
  signedBytes.set(clientDataHash, authData.bytes.length);

  const key = await importPasskeyPublicKey(
    params.publicKeySpki,
    params.publicKeyAlgorithm
  );
  const rawSig = base64UrlDecode(params.signature);

  let ok = false;
  if (params.publicKeyAlgorithm === -7) {
    const p1363Sig = derToP1363(rawSig, 32);
    ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      toArrayBuffer(p1363Sig),
      toArrayBuffer(signedBytes)
    );
  } else if (params.publicKeyAlgorithm === -257) {
    ok = await crypto.subtle.verify(
      { name: "RSASSA-PKCS1-v1_5" },
      key,
      toArrayBuffer(rawSig),
      toArrayBuffer(signedBytes)
    );
  } else {
    throw new Error(`Unsupported passkey algorithm: ${params.publicKeyAlgorithm}`);
  }

  if (!ok) {
    throw new Error("Passkey signature verification failed.");
  }

  // Clone-attack / replay protection
  if (params.storedCounter > 0 && authData.counter <= params.storedCounter) {
    throw new Error("Passkey counter check failed (possible cloned credential).");
  }

  return { newCounter: authData.counter };
}
