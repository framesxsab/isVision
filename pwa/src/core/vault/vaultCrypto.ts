/**
 * Encrypted Local Vault Backup & Restore using native Web Crypto API (`crypto.subtle`).
 *
 * Security design:
 * - Key derivation: PBKDF2 with SHA-256 and 600,000 iterations (OWASP recommended)
 *   with a fresh 16-byte cryptographic salt per export.
 * - Authenticated encryption: AES-256-GCM with a fresh 12-byte IV per export.
 * - Strictly validates JSON envelope schema before attempting decryption and validates
 *   decrypted `PersonalVaultSnapshot` structure before returning to callers so bad
 *   passphrases, tampered ciphertext, or corrupt files never overwrite live data.
 */

import type { PersonalVaultSnapshot } from "./personalVaultStore";

export const VAULT_BACKUP_SCHEMA_VERSION = 1;
export const VAULT_PBKDF2_ITERATIONS = 600_000;
export const VAULT_BACKUP_FILE_EXTENSION = ".isv-vault.json";

export interface EncryptedVaultEnvelope {
  schemaVersion: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}

export class VaultCryptoError extends Error {
  readonly code:
    | "WEAK_PASSPHRASE"
    | "UNSUPPORTED_CRYPTO"
    | "MALFORMED_ENVELOPE"
    | "DECRYPTION_FAILED"
    | "INVALID_PAYLOAD";

  constructor(
    code:
      | "WEAK_PASSPHRASE"
      | "UNSUPPORTED_CRYPTO"
      | "MALFORMED_ENVELOPE"
      | "DECRYPTION_FAILED"
      | "INVALID_PAYLOAD",
    message: string
  ) {
    super(message);
    this.name = "VaultCryptoError";
    this.code = code;
  }
}

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new VaultCryptoError(
      "UNSUPPORTED_CRYPTO",
      "Web Crypto API (crypto.subtle) is unavailable in this environment."
    );
  }
  return subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  if (typeof b64 !== "string" || !b64.trim()) {
    throw new VaultCryptoError(
      "MALFORMED_ENVELOPE",
      "Encrypted backup field is missing or empty."
    );
  }
  let binary: string;
  try {
    binary = atob(b64.trim());
  } catch {
    throw new VaultCryptoError(
      "MALFORMED_ENVELOPE",
      "Encrypted backup contains invalid Base64 encoding."
    );
  }
  const buffer = new ArrayBuffer(binary.length);
  const view = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    view[i] = binary.charCodeAt(i);
  }
  return view;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  if (!globalThis.crypto?.getRandomValues) {
    throw new VaultCryptoError(
      "UNSUPPORTED_CRYPTO",
      "Cryptographic random generator is unavailable in this environment."
    );
  }
  const buffer = new ArrayBuffer(length);
  const view = new Uint8Array(buffer);
  globalThis.crypto.getRandomValues(view);
  return view;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usage
  );
}

function validateEnvelope(raw: unknown): EncryptedVaultEnvelope {
  if (!raw || typeof raw !== "object") {
    throw new VaultCryptoError(
      "MALFORMED_ENVELOPE",
      "Backup file is not a valid encrypted vault JSON object."
    );
  }

  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== VAULT_BACKUP_SCHEMA_VERSION) {
    throw new VaultCryptoError(
      "MALFORMED_ENVELOPE",
      "Unsupported vault backup schema version."
    );
  }
  if (obj.kdf !== "PBKDF2-SHA256") {
    throw new VaultCryptoError(
      "MALFORMED_ENVELOPE",
      "Unsupported vault key derivation format."
    );
  }
  if (
    typeof obj.iterations !== "number" ||
    !Number.isInteger(obj.iterations) ||
    obj.iterations < 1 ||
    obj.iterations > 5_000_000
  ) {
    throw new VaultCryptoError(
      "MALFORMED_ENVELOPE",
      "Invalid key derivation iteration count in backup file."
    );
  }

  const saltB64 = typeof obj.saltB64 === "string" ? obj.saltB64 : "";
  const ivB64 = typeof obj.ivB64 === "string" ? obj.ivB64 : "";
  const ciphertextB64 =
    typeof obj.ciphertextB64 === "string" ? obj.ciphertextB64 : "";

  const salt = base64ToBytes(saltB64);
  const iv = base64ToBytes(ivB64);
  const ciphertext = base64ToBytes(ciphertextB64);

  if (salt.byteLength !== 16 || iv.byteLength !== 12 || ciphertext.byteLength < 17) {
    throw new VaultCryptoError(
      "MALFORMED_ENVELOPE",
      "Encrypted backup header or payload length is invalid."
    );
  }

  return {
    schemaVersion: 1,
    kdf: "PBKDF2-SHA256",
    iterations: obj.iterations,
    saltB64,
    ivB64,
    ciphertextB64,
  };
}

function validateDecryptedSnapshot(raw: unknown): PersonalVaultSnapshot {
  if (!raw || typeof raw !== "object") {
    throw new VaultCryptoError(
      "INVALID_PAYLOAD",
      "Decrypted vault backup did not contain a valid snapshot object."
    );
  }

  const obj = raw as Record<string, unknown>;
  if (
    obj.schemaVersion !== 1 ||
    !Array.isArray(obj.items) ||
    !Array.isArray(obj.contacts) ||
    !Array.isArray(obj.routines)
  ) {
    throw new VaultCryptoError(
      "INVALID_PAYLOAD",
      "Decrypted vault backup is missing required items, contacts, or routines."
    );
  }

  return {
    schemaVersion: 1,
    items: obj.items as PersonalVaultSnapshot["items"],
    contacts: obj.contacts as PersonalVaultSnapshot["contacts"],
    routines: obj.routines as PersonalVaultSnapshot["routines"],
    updatedAt: typeof obj.updatedAt === "number" ? obj.updatedAt : Date.now(),
  };
}

export async function encryptVaultBackup(
  snapshot: PersonalVaultSnapshot,
  passphrase: string,
  options?: { iterations?: number }
): Promise<EncryptedVaultEnvelope> {
  if (!passphrase || passphrase.length < 4) {
    throw new VaultCryptoError(
      "WEAK_PASSPHRASE",
      "Enter a passphrase of at least 4 characters to encrypt your backup."
    );
  }

  const subtle = getSubtleCrypto();
  const iterations = options?.iterations ?? VAULT_PBKDF2_ITERATIONS;
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveAesKey(passphrase, salt, iterations, ["encrypt"]);

  const encoded = new TextEncoder().encode(JSON.stringify(snapshot));
  const encryptedBuf = await subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded
  );

  return {
    schemaVersion: VAULT_BACKUP_SCHEMA_VERSION,
    kdf: "PBKDF2-SHA256",
    iterations,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(encryptedBuf)),
  };
}

export async function decryptVaultBackup(
  envelopeOrJson: unknown,
  passphrase: string
): Promise<PersonalVaultSnapshot> {
  if (!passphrase) {
    throw new VaultCryptoError(
      "WEAK_PASSPHRASE",
      "Enter the backup passphrase before restoring."
    );
  }

  let parsedRaw: unknown = envelopeOrJson;
  if (typeof envelopeOrJson === "string") {
    try {
      parsedRaw = JSON.parse(envelopeOrJson);
    } catch {
      throw new VaultCryptoError(
        "MALFORMED_ENVELOPE",
        "Backup file is not valid JSON."
      );
    }
  }

  const envelope = validateEnvelope(parsedRaw);
  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ciphertextB64);

  const subtle = getSubtleCrypto();
  const key = await deriveAesKey(
    passphrase,
    salt,
    envelope.iterations,
    ["decrypt"]
  );

  let decryptedBuf: ArrayBuffer;
  try {
    decryptedBuf = await subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext
    );
  } catch {
    throw new VaultCryptoError(
      "DECRYPTION_FAILED",
      "Could not decrypt backup. Check your passphrase or confirm the file was not modified."
    );
  }

  let snapshotRaw: unknown;
  try {
    snapshotRaw = JSON.parse(new TextDecoder().decode(decryptedBuf));
  } catch {
    throw new VaultCryptoError(
      "INVALID_PAYLOAD",
      "Decrypted backup contents are corrupt."
    );
  }

  return validateDecryptedSnapshot(snapshotRaw);
}
