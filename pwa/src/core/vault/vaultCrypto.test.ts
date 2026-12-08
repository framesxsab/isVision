import { describe, expect, it } from "vitest";
import {
  decryptVaultBackup,
  encryptVaultBackup,
  VAULT_BACKUP_SCHEMA_VERSION,
  VAULT_PBKDF2_ITERATIONS,
  VaultCryptoError,
} from "./vaultCrypto";
import type { PersonalVaultSnapshot } from "./personalVaultStore";

function sampleSnapshot(): PersonalVaultSnapshot {
  const now = 1_700_000_123_000;
  return {
    schemaVersion: 1,
    updatedAt: now,
    items: [
      {
        id: "item-med-1",
        label: "Lisinopril 10mg",
        spokenNote: "Take 1 after dinner",
        category: "medication",
        codes: ["RX482910"],
        keywords: ["lisinopril", "10mg"],
        fingerprint: "lisinopril 10mg",
        createdAt: now,
        updatedAt: now,
      },
    ],
    contacts: [
      {
        id: "contact-1",
        name: "Aunt Maya",
        relationshipContext: "Family",
        contactMethod: "email",
        contactValue: "maya@example.com",
        lastContactedAt: now - 86_400_000 * 5,
        reconnectEveryDays: 14,
        personalNotes: "Ask about garden",
        createdAt: now,
        updatedAt: now,
      },
    ],
    routines: [
      {
        id: "routine-1",
        title: "Braille practice",
        cue: "Morning coffee",
        completedDates: ["2026-12-07", "2026-12-08"],
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

describe("vaultCrypto", () => {
  it("defaults to 600,000 PBKDF2-SHA256 iterations", () => {
    expect(VAULT_PBKDF2_ITERATIONS).toBe(600_000);
    expect(VAULT_BACKUP_SCHEMA_VERSION).toBe(1);
  });

  it("encrypts and decrypts a full vault snapshot with unique salt and IV per export", async () => {
    const snapshot = sampleSnapshot();
    const passphrase = "correct-horse-battery-staple";

    const envA = await encryptVaultBackup(snapshot, passphrase, { iterations: 1000 });
    const envB = await encryptVaultBackup(snapshot, passphrase, { iterations: 1000 });

    expect(envA.schemaVersion).toBe(1);
    expect(envA.kdf).toBe("PBKDF2-SHA256");
    expect(envA.iterations).toBe(1000);
    expect(envA.saltB64).not.toBe(envB.saltB64);
    expect(envA.ivB64).not.toBe(envB.ivB64);
    expect(envA.ciphertextB64).not.toBe(envB.ciphertextB64);

    const restored = await decryptVaultBackup(JSON.stringify(envA), passphrase);
    expect(restored.items).toHaveLength(1);
    expect(restored.items[0]?.label).toBe("Lisinopril 10mg");
    expect(restored.contacts[0]?.name).toBe("Aunt Maya");
    expect(restored.routines[0]?.completedDates).toEqual([
      "2026-12-07",
      "2026-12-08",
    ]);
  });

  it("rejects wrong passphrase cleanly", async () => {
    const env = await encryptVaultBackup(sampleSnapshot(), "secret-passphrase", {
      iterations: 1000,
    });

    await expect(
      decryptVaultBackup(env, "wrong-passphrase")
    ).rejects.toThrowError(VaultCryptoError);

    try {
      await decryptVaultBackup(env, "wrong-passphrase");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultCryptoError);
      expect((err as VaultCryptoError).code).toBe("DECRYPTION_FAILED");
    }
  });

  it("rejects tampered ciphertext via AES-GCM authentication tag", async () => {
    const env = await encryptVaultBackup(sampleSnapshot(), "tamper-test-pass", {
      iterations: 1000,
    });

    // Flip first character in ciphertextB64 while keeping valid base64 length
    const mutatedFirst = env.ciphertextB64[0] === "A" ? "B" : "A";
    const tampered = {
      ...env,
      ciphertextB64: mutatedFirst + env.ciphertextB64.slice(1),
    };

    await expect(
      decryptVaultBackup(tampered, "tamper-test-pass")
    ).rejects.toThrowError(VaultCryptoError);
  });

  it("rejects malformed JSON and invalid envelope schemas", async () => {
    await expect(
      decryptVaultBackup("{not-json", "any-pass")
    ).rejects.toThrowError(VaultCryptoError);

    await expect(
      decryptVaultBackup(
        {
          schemaVersion: 99,
          kdf: "PBKDF2-SHA256",
          iterations: 1000,
          saltB64: "abcd",
          ivB64: "abcd",
          ciphertextB64: "abcd",
        },
        "any-pass"
      )
    ).rejects.toThrowError(VaultCryptoError);
  });
});
