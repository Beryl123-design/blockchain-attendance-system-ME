import crypto from "crypto"
import firebaseConfig from "@/firebase-applet-config.json"

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
const RECOVERY_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
const TOTP_STEP_SECONDS = 30
const TOTP_DIGITS = 6
export const TOTP_ISSUER = "ECG Accra West Payroll"
export const TOTP_MAX_ATTEMPTS = 5
export const TOTP_LOCKOUT_MS = 15 * 60 * 1000
export const TOTP_SESSION_MS = 15 * 60 * 1000

// Defense-in-depth in-memory server throttle per UID (protects against client replaying stale Firestore counters)
const serverFailureTracker = new Map<string, { failedAttempts: number; lockedUntilMs: number }>()

export interface VerifiedFirebaseCaller {
  uid: string
  email: string
}

/**
 * Verifies a Firebase Auth ID token directly against Firebase Identity Toolkit.
 * Never trusts client-supplied UIDs or emails without server-side verification.
 */
export async function verifyFirebaseIdToken(
  authHeader: string | null,
): Promise<VerifiedFirebaseCaller | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null
  }
  const idToken = authHeader.slice("Bearer ".length).trim()
  if (!idToken || idToken.length > 4096) {
    return null
  }

  const apiKey = firebaseConfig.apiKey
  if (!apiKey) {
    return null
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8000)

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        cache: "no-store",
        signal: controller.signal,
      },
    )
    if (!res.ok) {
      return null
    }
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; disabled?: boolean }>
    }
    const user = data.users?.[0]
    if (!user?.localId || user.disabled) {
      return null
    }
    return {
      uid: user.localId,
      email: user.email || `${user.localId}@ecg.com.gh`,
    }
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

let cachedDerivedKey: Buffer | null = null

function getEncryptionKey(): Buffer {
  if (cachedDerivedKey) return cachedDerivedKey

  const configuredSecret =
    process.env.TOTP_ENCRYPTION_KEY?.trim() || process.env.SESSION_SECRET?.trim()

  if (configuredSecret) {
    cachedDerivedKey = crypto.scryptSync(configuredSecret, "ecg-payroll-totp-v1", 32)
    return cachedDerivedKey
  }

  // Deterministic preview fallback derived from Firebase project identifiers so enrolled TOTP secrets
  // remain decryptable across dev restarts without embedding any literal secret string in source code.
  const projectMaterial = `${firebaseConfig.projectId}:${firebaseConfig.firestoreDatabaseId}:payroll-totp`
  const projectSalt = firebaseConfig.appId || "ecg-accra-west"
  cachedDerivedKey = crypto.scryptSync(projectMaterial, projectSalt, 32)
  return cachedDerivedKey
}

export function encryptTotpSecret(secretBase32: string, uid: string): string {
  const key = getEncryptionKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  // Bind ciphertext to the owner's UID via AAD so an encrypted secret cannot be transplanted to another account
  cipher.setAAD(Buffer.from(`totp:${uid}`, "utf8"))
  const encrypted = Buffer.concat([cipher.update(secretBase32, "utf8"), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `v1:${iv.toString("base64url")}:${authTag.toString("base64url")}:${encrypted.toString("base64url")}`
}

export function decryptTotpSecret(envelope: string, uid: string): string {
  const parts = envelope.split(":")
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted TOTP envelope.")
  }
  const iv = Buffer.from(parts[1], "base64url")
  const authTag = Buffer.from(parts[2], "base64url")
  const ciphertext = Buffer.from(parts[3], "base64url")
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error("Malformed encrypted TOTP envelope.")
  }

  const key = getEncryptionKey()
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
  decipher.setAAD(Buffer.from(`totp:${uid}`, "utf8"))
  decipher.setAuthTag(authTag)
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return decrypted.toString("utf8")
}

export function base32Encode(buffer: Buffer): string {
  let bits = 0
  let value = 0
  let output = ""

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i]
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  }

  return output
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=-]+/g, "")
  let bits = 0
  let value = 0
  const bytes: number[] = []

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i])
    if (idx === -1) {
      throw new Error("Invalid Base32 character in TOTP secret.")
    }
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }

  return Buffer.from(bytes)
}

export function generateBase32Secret(byteLength = 20): string {
  return base32Encode(crypto.randomBytes(byteLength))
}

export function formatSecretForDisplay(secretBase32: string): string {
  return secretBase32.match(/.{1,4}/g)?.join(" ") || secretBase32
}

export function buildOtpAuthUri(
  accountEmail: string,
  secretBase32: string,
  issuer: string = TOTP_ISSUER,
): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountEmail)}`
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  })
  return `otpauth://totp/${label}?${params.toString()}`
}

export function getCurrentTotpStep(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS)
}

/**
 * RFC 6238 / RFC 4226 TOTP generator using HMAC-SHA1.
 * Compatible with Google Authenticator, Microsoft Authenticator, Authy, 1Password, and Apple Passwords.
 */
export function generateTotpAtStep(secretBase32: string, step: number): string {
  const key = base32Decode(secretBase32)
  const counterBuffer = Buffer.alloc(8)
  counterBuffer.writeBigUInt64BE(BigInt(step), 0)

  const digest = crypto.createHmac("sha1", key).update(counterBuffer).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)

  const otp = binary % 10 ** TOTP_DIGITS
  return String(otp).padStart(TOTP_DIGITS, "0")
}

export function verifyTotpCode(
  secretBase32: string,
  rawCode: string,
  lastUsedStep: number | null,
  window = 1,
  nowMs: number = Date.now(),
): { valid: boolean; matchedStep: number | null; replayed: boolean } {
  const normalized = rawCode.replace(/\s+/g, "")
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false, matchedStep: null, replayed: false }
  }

  const candidateBuf = Buffer.from(normalized, "utf8")
  const currentStep = getCurrentTotpStep(nowMs)

  for (let offset = -window; offset <= window; offset++) {
    const step = currentStep + offset
    const expected = generateTotpAtStep(secretBase32, step)
    const expectedBuf = Buffer.from(expected, "utf8")

    if (
      candidateBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(candidateBuf, expectedBuf)
    ) {
      if (lastUsedStep !== null && step <= lastUsedStep) {
        return { valid: false, matchedStep: null, replayed: true }
      }
      return { valid: true, matchedStep: step, replayed: false }
    }
  }

  return { valid: false, matchedStep: null, replayed: false }
}

function hashRecoveryCode(uid: string, normalizedCode: string): string {
  return crypto
    .createHash("sha256")
    .update(`ecg-recovery:${uid}:${normalizedCode}`)
    .digest("hex")
}

export function generateRecoveryCodes(
  uid: string,
  count = 8,
): { plaintextCodes: string[]; hashedCodes: string[] } {
  const plaintextCodes: string[] = []
  const hashedCodes: string[] = []

  for (let i = 0; i < count; i++) {
    const randomBytes = crypto.randomBytes(10)
    let raw = ""
    for (let j = 0; j < 10; j++) {
      raw += RECOVERY_ALPHABET[randomBytes[j] % RECOVERY_ALPHABET.length]
    }
    const formatted = `${raw.slice(0, 5)}-${raw.slice(5, 10)}`
    plaintextCodes.push(formatted)
    hashedCodes.push(hashRecoveryCode(uid, raw))
  }

  return { plaintextCodes, hashedCodes }
}

export function verifyRecoveryCode(
  uid: string,
  rawCode: string,
  storedHashes: string[],
): { valid: boolean; remainingHashes: string[] } {
  const normalized = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, "")
  if (normalized.length < 8 || normalized.length > 16 || storedHashes.length === 0) {
    return { valid: false, remainingHashes: storedHashes }
  }

  const candidateHash = Buffer.from(hashRecoveryCode(uid, normalized), "utf8")
  let matchedIndex = -1

  for (let i = 0; i < storedHashes.length; i++) {
    const storedBuf = Buffer.from(storedHashes[i], "utf8")
    if (
      storedBuf.length === candidateHash.length &&
      crypto.timingSafeEqual(candidateHash, storedBuf)
    ) {
      matchedIndex = i
    }
  }

  if (matchedIndex === -1) {
    return { valid: false, remainingHashes: storedHashes }
  }

  const remainingHashes = storedHashes.filter((_, idx) => idx !== matchedIndex)
  return { valid: true, remainingHashes }
}

export function checkServerThrottle(uid: string, nowMs: number = Date.now()): {
  locked: boolean
  lockedUntilMs: number
  failedAttempts: number
} {
  const entry = serverFailureTracker.get(uid)
  if (!entry) {
    return { locked: false, lockedUntilMs: 0, failedAttempts: 0 }
  }
  if (entry.lockedUntilMs > nowMs) {
    return { locked: true, lockedUntilMs: entry.lockedUntilMs, failedAttempts: entry.failedAttempts }
  }
  if (entry.lockedUntilMs > 0 && entry.lockedUntilMs <= nowMs) {
    serverFailureTracker.delete(uid)
    return { locked: false, lockedUntilMs: 0, failedAttempts: 0 }
  }
  return { locked: false, lockedUntilMs: 0, failedAttempts: entry.failedAttempts }
}

export function recordServerFailure(uid: string, persistedAttempts: number, nowMs: number = Date.now()): {
  failedAttempts: number
  lockedUntil: string | null
} {
  const current = checkServerThrottle(uid, nowMs)
  const failedAttempts = Math.max(current.failedAttempts, persistedAttempts) + 1
  const lockedUntilMs = failedAttempts >= TOTP_MAX_ATTEMPTS ? nowMs + TOTP_LOCKOUT_MS : 0
  serverFailureTracker.set(uid, { failedAttempts, lockedUntilMs })
  return {
    failedAttempts,
    lockedUntil: lockedUntilMs > 0 ? new Date(lockedUntilMs).toISOString() : null,
  }
}

export function clearServerThrottle(uid: string): void {
  serverFailureTracker.delete(uid)
}
