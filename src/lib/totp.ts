/**
 * TOTP (Time-based One-Time Password) implementation for 2FA
 * Compatible with RFC 6238 and standard authenticator apps.
 *
 * Enrollment needs more than a secret: authenticator apps read an
 * `otpauth://totp/...` provisioning URI (the format documented by Google
 * Authenticator's "Key Uri Format"), which is what a QR code encodes.
 * `buildOTPAuthURI` produces it from a secret, account label and issuer (#691);
 * `generateTOTPURI` is the older positional wrapper kept for existing callers.
 */

import { generateHOTPSync } from "./totpSync";

/** Base32 alphabet used by TOTP secrets — no padding characters. */
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Supported OTP hash algorithms, as spelled in otpauth URIs. */
export type OTPAlgorithm = "SHA1" | "SHA256" | "SHA512";

/** Conventional TOTP parameters used by authenticator apps by default. */
export const TOTP_DEFAULT_ALGORITHM: OTPAlgorithm = "SHA1";
export const TOTP_DEFAULT_DIGITS = 6;
export const TOTP_DEFAULT_PERIOD_SECONDS = 30;

/**
 * Generate a random base32 secret key
 */
export function generateSecret(): string {
  const secretLength = 32;
  let secret = "";
  
  for (let i = 0; i < secretLength; i++) {
    const randomBytes = new Uint8Array(1);
    crypto.getRandomValues(randomBytes);
    secret += BASE32_ALPHABET[randomBytes[0] % BASE32_ALPHABET.length];
  }
  
  return secret;
}

export interface OTPAuthURIOptions {
  /** Base32 secret from `generateSecret()`. Spaces, hyphens and padding are ignored. */
  secret: string;
  /** Account label shown in the authenticator app, e.g. an email or username. */
  accountName: string;
  /** Issuer/organisation shown in the app. Omitted from the URI when empty. */
  issuer?: string;
  /** Hash algorithm. Defaults to SHA1 (what authenticator apps assume). */
  algorithm?: OTPAlgorithm;
  /** Number of code digits. Defaults to 6. */
  digits?: number;
  /** Code rotation period in seconds. Defaults to 30. */
  period?: number;
}

/**
 * `encodeURIComponent` leaves `!'()*` untouched, but they are awkward inside an
 * otpauth label (several apps parse the label themselves). Encode them too.
 */
function encodeURIPart(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Normalise a user-supplied Base32 secret: uppercase, drop whitespace,
 * hyphens and `=` padding.
 *
 * @throws {TypeError} When the remaining string isn't valid Base32.
 */
export function normalizeBase32Secret(secret: string): string {
  const normalized = secret.replace(/[\s-]/g, "").replace(/=+$/, "").toUpperCase();
  if (normalized.length === 0) {
    throw new TypeError("A TOTP secret is required to build a provisioning URI.");
  }
  if (!new RegExp(`^[${BASE32_ALPHABET}]+$`).test(normalized)) {
    throw new TypeError("TOTP secret must be Base32 (A-Z and 2-7).");
  }
  return normalized;
}

/**
 * Build a standard `otpauth://totp/...` provisioning URI for authenticator-app
 * enrollment (#691) — the string a QR code encodes.
 *
 * The label is `issuer:account`, with both halves URI-encoded and the colon
 * separator left literal; `issuer` is repeated as a query parameter because
 * authenticator apps only agree on the label prefix when both match. The
 * secret is emitted as unpadded uppercase Base32, and `algorithm`, `digits`
 * and `period` are always explicit so no app has to guess.
 *
 * @example
 * buildOTPAuthURI({
 *   secret: generateSecret(),
 *   accountName: "user@example.com",
 *   issuer: "SoroStream",
 * });
 * // => otpauth://totp/SoroStream:user%40example.com
 * //    ?secret=JBSWY3DPEHPK3PXP&issuer=SoroStream&algorithm=SHA1&digits=6&period=30
 *
 * @throws {TypeError} When the secret is empty or not Base32.
 */
export function buildOTPAuthURI({
  secret,
  accountName,
  issuer = "SoroStream",
  algorithm = TOTP_DEFAULT_ALGORITHM,
  digits = TOTP_DEFAULT_DIGITS,
  period = TOTP_DEFAULT_PERIOD_SECONDS,
}: OTPAuthURIOptions): string {
  const normalizedSecret = normalizeBase32Secret(secret);
  const encodedAccount = encodeURIPart(accountName);
  const trimmedIssuer = issuer.trim();
  const encodedIssuer = encodeURIPart(trimmedIssuer);

  // Label: "issuer:account" (issuer half omitted when the issuer is blank).
  const label = trimmedIssuer ? `${encodedIssuer}:${encodedAccount}` : encodedAccount;

  const params: Array<[string, string]> = [["secret", normalizedSecret]];
  if (trimmedIssuer) params.push(["issuer", encodedIssuer]);
  params.push(
    ["algorithm", algorithm],
    ["digits", String(digits)],
    ["period", String(period)],
  );

  const query = params.map(([key, value]) => `${key}=${value}`).join("&");
  return `otpauth://totp/${label}?${query}`;
}

/**
 * Generate TOTP URI for QR code.
 *
 * Positional wrapper around `buildOTPAuthURI` kept for existing callers.
 */
export function generateTOTPURI(
  secret: string,
  accountName: string,
  issuer: string = "SoroStream"
): string {
  return buildOTPAuthURI({ secret, accountName, issuer });
}

/**
 * Generate recovery codes (8 single-use codes)
 */
export function generateRecoveryCodes(): string[] {
  const codes: string[] = [];
  
  for (let i = 0; i < 8; i++) {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    const code = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    codes.push(code);
  }
  
  return codes;
}

/**
 * Decode a Base32 string (RFC 4648, no padding) into raw bytes.
 */
function base32ToBytes(base32: string): Uint8Array {
  const normalized = normalizeBase32Secret(base32);
  let bits = "";
  for (const char of normalized) {
    const value = BASE32_ALPHABET.indexOf(char);
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return new Uint8Array(bytes);
}

/** Map our OTPAlgorithm names to Web Crypto HMAC hash names. */
function hmacHashName(algorithm: OTPAlgorithm): string {
  switch (algorithm) {
    case "SHA256":
      return "SHA-256";
    case "SHA512":
      return "SHA-512";
    default:
      return "SHA-1";
  }
}

/**
 * Generate the TOTP code for a given counter (time step), per RFC 6238 /
 * RFC 4226 (HOTP). Uses Web Crypto's HMAC, so it only runs where
 * `crypto.subtle` is available (browsers, and Node 19+ globally).
 */
async function generateHOTP(
  secret: string,
  counter: number,
  digits: number = TOTP_DEFAULT_DIGITS,
  algorithm: OTPAlgorithm = TOTP_DEFAULT_ALGORITHM
): Promise<string> {
  const keyBytes = base32ToBytes(secret);
  const counterBytes = new Uint8Array(8);
  // Counter is encoded as an 8-byte big-endian integer.
  let counterValue = counter;
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = counterValue & 0xff;
    counterValue = Math.floor(counterValue / 256);
  }

  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes as BufferSource,
    { name: "HMAC", hash: hmacHashName(algorithm) },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, counterBytes as BufferSource);
  const hmac = new Uint8Array(signature);

  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % Math.pow(10, digits);
  return otp.toString().padStart(digits, "0");
}

/**
 * Generate the current TOTP code for a secret (RFC 6238). Exposed mainly
 * for tests; `verifyTOTP` is what callers should use to check a user-entered
 * code.
 */
export async function generateTOTP(
  secret: string,
  options: {
    digits?: number;
    algorithm?: OTPAlgorithm;
    period?: number;
    timestamp?: number;
  } = {}
): Promise<string> {
  const {
    digits = TOTP_DEFAULT_DIGITS,
    algorithm = TOTP_DEFAULT_ALGORITHM,
    period = TOTP_DEFAULT_PERIOD_SECONDS,
    timestamp = Date.now(),
  } = options;
  const counter = Math.floor(timestamp / 1000 / period);
  return generateHOTP(secret, counter, digits, algorithm);
}

/**
 * Validate a user-entered code's *format* only (6 digits).
 */
export function isValidTOTPFormat(token: string): boolean {
  return /^\d{6}$/.test(token);
}

/**
 * Synchronously validate a 6-digit TOTP `token` against `secret` within
 * `±window` 30-second time steps around `timestamp` per RFC 6238 (#996).
 */
export function validateTOTP(
  secret: string,
  token: string,
  window: number = 1,
  timestamp: number = Date.now(),
): boolean {
  if (!Number.isInteger(window) || window < 0) {
    throw new RangeError("TOTP window must be a non-negative integer.");
  }
  const keyBytes = base32ToBytes(secret);
  if (!isValidTOTPFormat(token)) return false;

  const counter = Math.floor(timestamp / 1000 / TOTP_DEFAULT_PERIOD_SECONDS);
  for (let errorWindow = -window; errorWindow <= window; errorWindow++) {
    const step = counter + errorWindow;
    if (step < 0) continue;
    const candidate = generateHOTPSync(keyBytes, step, TOTP_DEFAULT_DIGITS);
    let diff = 0;
    for (let i = 0; i < TOTP_DEFAULT_DIGITS; i++) {
      diff |= candidate.charCodeAt(i) ^ token.charCodeAt(i);
    }
    if (diff === 0) return true;
  }
  return false;
}

/**
 * Tracks the highest accepted time-step counter per normalized TOTP secret
 * to prevent replay/reuse of a previously-accepted code within the same or
 * adjacent time window (#998).
 */
const lastAcceptedStepBySecret = new Map<string, number>();

/**
 * Clear recorded TOTP replay-protection state (all secrets, or a single secret).
 * Intended for tests or when a secret is rotated/revoked.
 */
export function clearTOTPReplayCache(secret?: string): void {
  if (secret === undefined) {
    lastAcceptedStepBySecret.clear();
    return;
  }
  lastAcceptedStepBySecret.delete(normalizeBase32Secret(secret));
}

/**
 * Verify a TOTP code against `secret`, per RFC 6238. Checks the current
 * time step and `window` steps on either side (to tolerate clock drift),
 * so a code generated slightly before or after "now" still verifies.
 *
 * Rejects any code whose matched time step is at or before the most recently
 * accepted time step for `secret`, preventing replay attacks (#998).
 */
export async function verifyTOTP(
  secret: string,
  token: string,
  options: {
    digits?: number;
    algorithm?: OTPAlgorithm;
    period?: number;
    timestamp?: number;
    window?: number;
  } = {}
): Promise<boolean> {
  if (!/^\d{6}$/.test(token)) return false;

  const {
    digits = TOTP_DEFAULT_DIGITS,
    algorithm = TOTP_DEFAULT_ALGORITHM,
    period = TOTP_DEFAULT_PERIOD_SECONDS,
    timestamp = Date.now(),
    window = 1,
  } = options;

  const normalizedSecret = normalizeBase32Secret(secret);
  const lastAcceptedStep = lastAcceptedStepBySecret.get(normalizedSecret);
  const counter = Math.floor(timestamp / 1000 / period);

  for (let errorWindow = -window; errorWindow <= window; errorWindow++) {
    const step = counter + errorWindow;
    if (lastAcceptedStep !== undefined && step <= lastAcceptedStep) {
      continue;
    }
    const candidate = await generateHOTP(normalizedSecret, step, digits, algorithm);
    if (candidate === token) {
      lastAcceptedStepBySecret.set(normalizedSecret, step);
      return true;
    }
  }
  return false;
}

const HASH_SECRET_ITERATIONS = 100_000;
const HASH_SECRET_SALT_BYTES = 16;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function derivePBKDF2Sha256(
  secret: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret) as BufferSource,
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return new Uint8Array(bits);
}

/**
 * Hash a secret for storage using PBKDF2-SHA256 with a per-call random salt
 * (or an explicit per-user salt when provided). Never stores raw or unsalted
 * secrets (#999).
 *
 * Output format: `pbkdf2$sha256$<iterations>$<saltHex>$<derivedHex>`
 */
export async function hashSecret(
  secret: string,
  salt?: string | Uint8Array
): Promise<string> {
  let saltBytes: Uint8Array;
  if (salt === undefined) {
    saltBytes = new Uint8Array(HASH_SECRET_SALT_BYTES);
    crypto.getRandomValues(saltBytes);
  } else if (typeof salt === "string") {
    saltBytes = new TextEncoder().encode(salt);
  } else {
    saltBytes = salt;
  }

  const derived = await derivePBKDF2Sha256(secret, saltBytes, HASH_SECRET_ITERATIONS);
  return `pbkdf2$sha256$${HASH_SECRET_ITERATIONS}$${bytesToHex(saltBytes)}$${bytesToHex(derived)}`;
}

/**
 * Verify a raw secret against a hash produced by `hashSecret` in constant time.
 */
export async function verifyHashedSecret(
  secret: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 5 || parts[0] !== "pbkdf2" || parts[1] !== "sha256") {
    return false;
  }
  const iterations = Number(parts[2]);
  if (!Number.isInteger(iterations) || iterations <= 0) {
    return false;
  }
  const saltBytes = hexToBytes(parts[3]);
  const expectedBytes = hexToBytes(parts[4]);
  if (!saltBytes || !expectedBytes) {
    return false;
  }

  const derived = await derivePBKDF2Sha256(secret, saltBytes, iterations);
  if (derived.length !== expectedBytes.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < derived.length; i++) {
    diff |= derived[i] ^ expectedBytes[i];
  }
  return diff === 0;
}

/**
 * Verify recovery code format
 */
export function isValidRecoveryCode(code: string): boolean {
  return /^[A-F0-9]{8}$/.test(code);
}

/**
 * Format recovery code for display (add hyphens for readability)
 */
export function formatRecoveryCode(code: string): string {
  if (code.length === 8) {
    return `${code.slice(0, 4)}-${code.slice(4)}`;
  }
  return code;
}
