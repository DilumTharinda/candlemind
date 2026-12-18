const IV_BYTES = 12;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < 16) {
    throw new Error(
      "Encryption secret must be configured (at least 16 characters)"
    );
  }
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret)
  );
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

/**
 * Encrypt sensitive text at rest using AES-256-GCM.
 * Format: aesgcm$<ivBase64>$<ciphertextBase64>
 */
export async function encryptSecret(
  plaintext: string,
  secret: string
): Promise<string> {
  const key = await deriveAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plaintext)
  );
  return `aesgcm$${toBase64(iv)}$${toBase64(new Uint8Array(encrypted))}`;
}

/**
 * Decrypt a value produced by encryptSecret.
 */
export async function decryptSecret(
  stored: string,
  secret: string
): Promise<string> {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "aesgcm") {
    throw new Error("Invalid encrypted secret format");
  }
  const key = await deriveAesKey(secret);
  const iv = fromBase64(parts[1]);
  const ciphertext = fromBase64(parts[2]);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  return new TextDecoder().decode(decrypted);
}
