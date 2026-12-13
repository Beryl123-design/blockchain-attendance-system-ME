export interface PayrollTotpEnrollment {
  version: 1
  encryptedSecret: string
  enrolledAt: string
  issuer: string
  accountEmail: string
  lastUsedStep: number | null
  failedAttempts: number
  lockedUntil: string | null
  recoveryCodeHashes: string[]
}

export interface TotpSetupResponse {
  qrCodeDataUrl: string
  manualKey: string
  formattedManualKey: string
  issuer: string
  accountEmail: string
  setupEnvelope: string
  recoveryCodes: string[]
  recoveryCodeHashes: string[]
}

export interface TotpConfirmResponse {
  enrolled: true
  enrollment: PayrollTotpEnrollment
  verifiedUntil: string
}

export interface TotpVerifyResponse {
  verified: boolean
  method?: "totp" | "recovery"
  remainingRecoveryCodes?: number
  verifiedUntil?: string
  updatedEnrollment?: PayrollTotpEnrollment
  attemptsRemaining?: number
  lockedUntil?: string | null
  replayed?: boolean
  error?: string
}
