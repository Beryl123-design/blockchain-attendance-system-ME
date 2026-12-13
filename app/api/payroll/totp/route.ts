import { NextRequest, NextResponse } from "next/server"
import QRCode from "qrcode"
import { z } from "zod"
import {
  TOTP_ISSUER,
  TOTP_MAX_ATTEMPTS,
  TOTP_SESSION_MS,
  buildOtpAuthUri,
  checkServerThrottle,
  clearServerThrottle,
  decryptTotpSecret,
  encryptTotpSecret,
  formatSecretForDisplay,
  generateBase32Secret,
  generateRecoveryCodes,
  recordServerFailure,
  verifyFirebaseIdToken,
  verifyRecoveryCode,
  verifyTotpCode,
} from "@/lib/totp-server"
import type { PayrollTotpEnrollment } from "@/lib/totp-types"

export const runtime = "nodejs"

const enrollmentSchema = z.object({
  version: z.literal(1),
  encryptedSecret: z.string().min(20).max(512),
  enrolledAt: z.string().min(10).max(64),
  issuer: z.string().min(1).max(120),
  accountEmail: z.string().min(3).max(200),
  lastUsedStep: z.number().int().nullable(),
  failedAttempts: z.number().int().min(0).max(100),
  lockedUntil: z.string().max(64).nullable(),
  recoveryCodeHashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(16),
})

const requestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("setup"),
  }),
  z.object({
    action: z.literal("confirm"),
    setupEnvelope: z.string().min(20).max(512),
    code: z.string().min(6).max(16),
    recoveryCodeHashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(16),
  }),
  z.object({
    action: z.literal("verify"),
    enrollment: enrollmentSchema,
    code: z.string().min(6).max(24),
    isRecoveryCode: z.boolean().optional().default(false),
  }),
])

export async function POST(request: NextRequest) {
  const caller = await verifyFirebaseIdToken(request.headers.get("authorization"))
  if (!caller) {
    return NextResponse.json(
      { error: "Authentication required. Please sign in again to manage Payroll 2FA." },
      { status: 401 },
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 })
  }

  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid 2FA request payload." },
      { status: 400 },
    )
  }

  const payload = parsed.data

  if (payload.action === "setup") {
    const secretBase32 = generateBase32Secret(20)
    const otpauthUri = buildOtpAuthUri(caller.email, secretBase32, TOTP_ISSUER)
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#000080",
        light: "#FFFFFF",
      },
    })

    const setupEnvelope = encryptTotpSecret(secretBase32, caller.uid)
    const { plaintextCodes, hashedCodes } = generateRecoveryCodes(caller.uid, 8)

    return NextResponse.json({
      qrCodeDataUrl,
      manualKey: secretBase32,
      formattedManualKey: formatSecretForDisplay(secretBase32),
      issuer: TOTP_ISSUER,
      accountEmail: caller.email,
      setupEnvelope,
      recoveryCodes: plaintextCodes,
      recoveryCodeHashes: hashedCodes,
    })
  }

  if (payload.action === "confirm") {
    let secretBase32: string
    try {
      secretBase32 = decryptTotpSecret(payload.setupEnvelope, caller.uid)
    } catch {
      return NextResponse.json(
        { error: "Setup session is invalid or expired. Please restart Authenticator setup." },
        { status: 400 },
      )
    }

    const result = verifyTotpCode(secretBase32, payload.code, null, 1)
    if (!result.valid || result.matchedStep === null) {
      return NextResponse.json(
        {
          error:
            "That 6-digit code did not match. Ensure your phone's clock is set to automatic time and try the current code.",
        },
        { status: 400 },
      )
    }

    clearServerThrottle(caller.uid)

    const enrollment: PayrollTotpEnrollment = {
      version: 1,
      encryptedSecret: payload.setupEnvelope,
      enrolledAt: new Date().toISOString(),
      issuer: TOTP_ISSUER,
      accountEmail: caller.email,
      lastUsedStep: result.matchedStep,
      failedAttempts: 0,
      lockedUntil: null,
      recoveryCodeHashes: payload.recoveryCodeHashes,
    }

    return NextResponse.json({
      enrolled: true,
      enrollment,
      verifiedUntil: new Date(Date.now() + TOTP_SESSION_MS).toISOString(),
    })
  }

  // action === "verify"
  const nowMs = Date.now()
  const enrollment: PayrollTotpEnrollment = payload.enrollment
  const persistedLockMs = enrollment.lockedUntil ? Date.parse(enrollment.lockedUntil) : 0
  const serverThrottle = checkServerThrottle(caller.uid, nowMs)
  const effectiveLockMs = Math.max(
    Number.isFinite(persistedLockMs) ? persistedLockMs : 0,
    serverThrottle.lockedUntilMs,
  )

  if (effectiveLockMs > nowMs) {
    const minutesLeft = Math.max(1, Math.ceil((effectiveLockMs - nowMs) / 60000))
    return NextResponse.json(
      {
        verified: false,
        lockedUntil: new Date(effectiveLockMs).toISOString(),
        attemptsRemaining: 0,
        error: `Too many failed 2FA attempts. Payroll verification is locked for ${minutesLeft} more minute${minutesLeft === 1 ? "" : "s"}.`,
      },
      { status: 429 },
    )
  }

  if (payload.isRecoveryCode) {
    const recoveryResult = verifyRecoveryCode(
      caller.uid,
      payload.code,
      enrollment.recoveryCodeHashes,
    )

    if (!recoveryResult.valid) {
      const failure = recordServerFailure(caller.uid, enrollment.failedAttempts, nowMs)
      const attemptsRemaining = Math.max(0, TOTP_MAX_ATTEMPTS - failure.failedAttempts)
      const updatedEnrollment: PayrollTotpEnrollment = {
        ...enrollment,
        failedAttempts: failure.failedAttempts,
        lockedUntil: failure.lockedUntil,
      }
      return NextResponse.json(
        {
          verified: false,
          attemptsRemaining,
          lockedUntil: failure.lockedUntil,
          updatedEnrollment,
          error: failure.lockedUntil
            ? "Too many failed attempts. Payroll 2FA has been locked for 15 minutes."
            : `Invalid backup recovery code. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? "" : "s"} remaining.`,
        },
        { status: failure.lockedUntil ? 429 : 401 },
      )
    }

    clearServerThrottle(caller.uid)
    const updatedEnrollment: PayrollTotpEnrollment = {
      ...enrollment,
      failedAttempts: 0,
      lockedUntil: null,
      recoveryCodeHashes: recoveryResult.remainingHashes,
    }

    return NextResponse.json({
      verified: true,
      method: "recovery",
      remainingRecoveryCodes: recoveryResult.remainingHashes.length,
      verifiedUntil: new Date(nowMs + TOTP_SESSION_MS).toISOString(),
      updatedEnrollment,
    })
  }

  let secretBase32: string
  try {
    secretBase32 = decryptTotpSecret(enrollment.encryptedSecret, caller.uid)
  } catch {
    return NextResponse.json(
      {
        verified: false,
        error:
          "Your saved Authenticator key could not be decrypted for this account. Please re-enroll your Authenticator app.",
      },
      { status: 400 },
    )
  }

  const check = verifyTotpCode(secretBase32, payload.code, enrollment.lastUsedStep, 1, nowMs)

  if (check.replayed) {
    return NextResponse.json(
      {
        verified: false,
        replayed: true,
        error:
          "This 6-digit code was already used. Wait a few seconds for your Authenticator app to generate the next code.",
      },
      { status: 409 },
    )
  }

  if (!check.valid || check.matchedStep === null) {
    const failure = recordServerFailure(caller.uid, enrollment.failedAttempts, nowMs)
    const attemptsRemaining = Math.max(0, TOTP_MAX_ATTEMPTS - failure.failedAttempts)
    const updatedEnrollment: PayrollTotpEnrollment = {
      ...enrollment,
      failedAttempts: failure.failedAttempts,
      lockedUntil: failure.lockedUntil,
    }
    return NextResponse.json(
      {
        verified: false,
        attemptsRemaining,
        lockedUntil: failure.lockedUntil,
        updatedEnrollment,
        error: failure.lockedUntil
          ? "Too many failed attempts. Payroll 2FA has been locked for 15 minutes."
          : `Invalid 6-digit Authenticator code. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? "" : "s"} remaining.`,
      },
      { status: failure.lockedUntil ? 429 : 401 },
    )
  }

  clearServerThrottle(caller.uid)
  const updatedEnrollment: PayrollTotpEnrollment = {
    ...enrollment,
    lastUsedStep: check.matchedStep,
    failedAttempts: 0,
    lockedUntil: null,
  }

  return NextResponse.json({
    verified: true,
    method: "totp",
    verifiedUntil: new Date(nowMs + TOTP_SESSION_MS).toISOString(),
    updatedEnrollment,
  })
}
