function base64UrlToUint8Array(input: string): Uint8Array {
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

function bufferSourceToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

export function isPasskeySupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.credentials?.create) &&
    Boolean(navigator.credentials?.get)
  );
}

export interface ServerRegistrationOptions {
  challenge: string;
  rp: { name: string; id: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: Array<{ type: "public-key"; alg: number }>;
  timeout?: number;
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
  excludeCredentials?: Array<{
    id: string;
    type: "public-key";
    transports?: string[];
  }>;
}

export interface RegistrationResult {
  challenge: string;
  credential_id: string;
  client_data_json: string;
  authenticator_data: string;
  public_key: string;
  algorithm: number;
  transports: string[];
}

export async function createPasskeyCredential(
  options: ServerRegistrationOptions
): Promise<RegistrationResult> {
  if (!isPasskeySupported()) {
    throw new Error("Passkeys are not supported on this browser or device.");
  }

  const userIdBytes = new TextEncoder().encode(options.user.id);
  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: toArrayBuffer(base64UrlToUint8Array(options.challenge)),
    rp: options.rp,
    user: {
      id: toArrayBuffer(userIdBytes),
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: options.pubKeyCredParams.map((p) => ({
      type: "public-key" as const,
      alg: p.alg,
    })),
    timeout: options.timeout ?? 60_000,
    authenticatorSelection: options.authenticatorSelection,
    attestation: options.attestation ?? "none",
    excludeCredentials: (options.excludeCredentials ?? []).map((cred) => ({
      id: toArrayBuffer(base64UrlToUint8Array(cred.id)),
      type: "public-key" as const,
      transports: cred.transports as AuthenticatorTransport[] | undefined,
    })),
  };

  const credential = (await navigator.credentials.create({
    publicKey,
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error("Passkey setup was cancelled.");
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  const authDataBuf =
    typeof response.getAuthenticatorData === "function"
      ? response.getAuthenticatorData()
      : null;
  const spkiBuf =
    typeof response.getPublicKey === "function"
      ? response.getPublicKey()
      : null;
  const algorithm =
    typeof response.getPublicKeyAlgorithm === "function"
      ? response.getPublicKeyAlgorithm()
      : -7;

  if (!authDataBuf || !spkiBuf) {
    throw new Error(
      "Your browser does not expose WebAuthn public key helpers. Please update your browser or use Authenticator App / Email OTP."
    );
  }

  const transports =
    typeof response.getTransports === "function" ? response.getTransports() : [];

  return {
    challenge: options.challenge,
    credential_id: bufferSourceToBase64Url(credential.rawId),
    client_data_json: bufferSourceToBase64Url(response.clientDataJSON),
    authenticator_data: bufferSourceToBase64Url(authDataBuf),
    public_key: bufferSourceToBase64Url(spkiBuf),
    algorithm,
    transports,
  };
}

export interface ServerAuthenticationOptions {
  challenge: string;
  rpId?: string;
  timeout?: number;
  userVerification?: UserVerificationRequirement;
  allowCredentials?: Array<{
    id: string;
    type: "public-key";
    transports?: string[];
  }>;
}

export interface AssertionResult {
  challenge: string;
  credential_id: string;
  client_data_json: string;
  authenticator_data: string;
  signature: string;
}

export async function getPasskeyAssertion(
  options: ServerAuthenticationOptions
): Promise<AssertionResult> {
  if (!isPasskeySupported()) {
    throw new Error("Passkeys are not supported on this browser or device.");
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: toArrayBuffer(base64UrlToUint8Array(options.challenge)),
    rpId: options.rpId,
    timeout: options.timeout ?? 60_000,
    userVerification: options.userVerification ?? "preferred",
    allowCredentials: (options.allowCredentials ?? []).map((cred) => ({
      id: toArrayBuffer(base64UrlToUint8Array(cred.id)),
      type: "public-key" as const,
      transports: cred.transports as AuthenticatorTransport[] | undefined,
    })),
  };

  const credential = (await navigator.credentials.get({
    publicKey,
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error("Passkey verification was cancelled.");
  }

  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    challenge: options.challenge,
    credential_id: bufferSourceToBase64Url(credential.rawId),
    client_data_json: bufferSourceToBase64Url(response.clientDataJSON),
    authenticator_data: bufferSourceToBase64Url(response.authenticatorData),
    signature: bufferSourceToBase64Url(response.signature),
  };
}
