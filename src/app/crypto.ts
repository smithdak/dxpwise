import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import type {
  EncryptedCredential,
  ProviderConnectionScope,
  ProviderName,
} from "./types.js";

const AES_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;

export interface CredentialCipherOptions {
  currentKeyVersion: number;
  keys: ReadonlyMap<number, Uint8Array>;
  fingerprintKey?: Uint8Array;
}

export interface CredentialSecretContext {
  connectionId: string;
  scope: ProviderConnectionScope;
  ownerId: string;
  provider: ProviderName;
}

export class CredentialEncryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CredentialEncryptionError";
  }
}

/**
 * Versioned AES-256-GCM encryption for provider credentials.
 *
 * The authenticated context is bound as GCM additional authenticated data, so
 * ciphertext copied to another connection or owner cannot be decrypted.
 */
export class CredentialCipher {
  readonly currentKeyVersion: number;
  private readonly keys: ReadonlyMap<number, Buffer>;
  private readonly fingerprintKey: Buffer;

  constructor(options: CredentialCipherOptions) {
    if (!Number.isSafeInteger(options.currentKeyVersion) || options.currentKeyVersion < 1) {
      throw new CredentialEncryptionError("credential key version must be a positive integer");
    }
    const keys = new Map<number, Buffer>();
    for (const [version, value] of options.keys) {
      const key = Buffer.from(value);
      if (key.byteLength !== AES_KEY_BYTES) {
        throw new CredentialEncryptionError(
          `credential encryption key v${version} must decode to 32 bytes`,
        );
      }
      keys.set(version, key);
    }
    const currentKey = keys.get(options.currentKeyVersion);
    if (!currentKey) {
      throw new CredentialEncryptionError(
        `credential encryption key v${options.currentKeyVersion} is unavailable`,
      );
    }
    const fingerprintKey = Buffer.from(options.fingerprintKey ?? currentKey);
    if (fingerprintKey.byteLength < AES_KEY_BYTES) {
      throw new CredentialEncryptionError("credential fingerprint key must be at least 32 bytes");
    }
    this.currentKeyVersion = options.currentKeyVersion;
    this.keys = keys;
    this.fingerprintKey = fingerprintKey;
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): CredentialCipher {
    const version = parseVersion(env.DXPWISE_CREDENTIAL_KEY_VERSION ?? "1");
    const keys = new Map<number, Uint8Array>();

    if (env.DXPWISE_CREDENTIAL_ENCRYPTION_KEYS) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(env.DXPWISE_CREDENTIAL_ENCRYPTION_KEYS);
      } catch {
        throw new CredentialEncryptionError(
          "DXPWISE_CREDENTIAL_ENCRYPTION_KEYS must be a JSON object",
        );
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new CredentialEncryptionError(
          "DXPWISE_CREDENTIAL_ENCRYPTION_KEYS must be a JSON object",
        );
      }
      for (const [rawVersion, rawKey] of Object.entries(parsed)) {
        if (typeof rawKey !== "string") {
          throw new CredentialEncryptionError("credential encryption keys must be strings");
        }
        keys.set(parseVersion(rawVersion), decodeKey(rawKey, rawVersion));
      }
    }

    if (env.DXPWISE_CREDENTIAL_ENCRYPTION_KEY) {
      keys.set(
        version,
        decodeKey(env.DXPWISE_CREDENTIAL_ENCRYPTION_KEY, String(version)),
      );
    }
    if (keys.size === 0) {
      throw new CredentialEncryptionError(
        "DXPWISE_CREDENTIAL_ENCRYPTION_KEY is required for stored provider credentials",
      );
    }

    const fingerprintKey = env.DXPWISE_CREDENTIAL_FINGERPRINT_KEY
      ? decodeKey(env.DXPWISE_CREDENTIAL_FINGERPRINT_KEY, "fingerprint")
      : undefined;
    return new CredentialCipher({
      currentKeyVersion: version,
      keys,
      fingerprintKey,
    });
  }

  encrypt(secret: string, context: CredentialSecretContext): EncryptedCredential {
    if (!secret) throw new CredentialEncryptionError("credential must not be empty");
    const key = this.keys.get(this.currentKeyVersion);
    if (!key) throw new CredentialEncryptionError("current credential key is unavailable");
    const iv = randomBytes(GCM_IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(contextBuffer(context));
    const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      ciphertext: ciphertext.toString("base64"),
      iv: iv.toString("base64"),
      authTag: authTag.toString("base64"),
      fingerprint: createHmac("sha256", this.fingerprintKey)
        .update(secret)
        .digest("base64url"),
      keyVersion: this.currentKeyVersion,
      lastFour: secret.slice(-4),
    };
  }

  decrypt(payload: EncryptedCredential, context: CredentialSecretContext): string {
    const key = this.keys.get(payload.keyVersion);
    if (!key) {
      throw new CredentialEncryptionError(
        `credential encryption key v${payload.keyVersion} is unavailable`,
      );
    }
    try {
      const iv = Buffer.from(payload.iv, "base64");
      const authTag = Buffer.from(payload.authTag, "base64");
      if (iv.byteLength !== GCM_IV_BYTES || authTag.byteLength !== 16) {
        throw new Error("invalid GCM parameters");
      }
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAAD(contextBuffer(context));
      decipher.setAuthTag(authTag);
      return Buffer.concat([
        decipher.update(Buffer.from(payload.ciphertext, "base64")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      throw new CredentialEncryptionError("provider credential could not be decrypted");
    }
  }
}

export function providerConnectionSecretContext(
  context: CredentialSecretContext,
): CredentialSecretContext {
  if (
    !context.connectionId ||
    !context.ownerId ||
    !context.provider ||
    !context.scope
  ) {
    throw new CredentialEncryptionError("complete credential context is required");
  }
  return context;
}

function contextBuffer(context: CredentialSecretContext): Buffer {
  const checked = providerConnectionSecretContext(context);
  return Buffer.from(
    `dxpwise:provider-connection:v1:${checked.connectionId}:${checked.scope}:${checked.ownerId}:${checked.provider}`,
    "utf8",
  );
}

function parseVersion(value: string): number {
  const version = Number(value);
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new CredentialEncryptionError("credential key version must be a positive integer");
  }
  return version;
}

function decodeKey(value: string, label: string): Buffer {
  const key = Buffer.from(value, "base64");
  if (key.byteLength !== AES_KEY_BYTES) {
    throw new CredentialEncryptionError(
      `credential encryption key ${label} must be base64-encoded 32 bytes`,
    );
  }
  return key;
}
