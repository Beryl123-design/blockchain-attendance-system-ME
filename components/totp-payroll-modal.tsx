"use client"

import { useState, useEffect, useCallback } from "react"
import {
  ShieldCheck,
  Smartphone,
  KeyRound,
  Copy,
  Check,
  Download,
  RefreshCw,
  AlertTriangle,
  Lock,
  Trash2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { getFirebaseAuth } from "@/lib/firebase"
import { saveSettings, createAuditLog } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import type {
  PayrollTotpEnrollment,
  TotpSetupResponse,
  TotpConfirmResponse,
  TotpVerifyResponse,
} from "@/lib/totp-types"

interface TotpPayrollModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: "verify" | "manage"
  actionLabel?: string
  enrollment: PayrollTotpEnrollment | null
  onEnrollmentChange: (enrollment: PayrollTotpEnrollment | null) => void
  onVerified: (verifiedUntil: string, method: "totp" | "recovery") => void
}

type ModalView = "verify" | "enroll" | "manage"

export function TotpPayrollModal({
  open,
  onOpenChange,
  mode,
  actionLabel,
  enrollment,
  onEnrollmentChange,
  onVerified,
}: TotpPayrollModalProps) {
  const { profile } = useAuth()
  const [view, setView] = useState<ModalView>("verify")
  const [secondsLeft, setSecondsLeft] = useState(30)

  // Enrollment state
  const [setupLoading, setSetupLoading] = useState(false)
  const [setupData, setSetupData] = useState<TotpSetupResponse | null>(null)
  const [confirmCode, setConfirmCode] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [copiedKey, setCopiedKey] = useState(false)
  const [copiedRecovery, setCopiedRecovery] = useState(false)
  const [savedCodesAck, setSavedCodesAck] = useState(false)

  // Verification state
  const [verifyCode, setVerifyCode] = useState("")
  const [useRecovery, setUseRecovery] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [resetConfirming, setResetConfirming] = useState(false)
  const [resetting, setResetting] = useState(false)

  // Feedback
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)

  const getBearerHeaders = useCallback(async () => {
    const user = getFirebaseAuth().currentUser
    if (!user) {
      throw new Error("Your sign-in session expired. Please sign in again.")
    }
    const idToken = await user.getIdToken()
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    }
  }, [])

  const startEnrollment = useCallback(async () => {
    setSetupLoading(true)
    setErrorMessage(null)
    setInfoMessage(null)
    setConfirmCode("")
    setSavedCodesAck(false)
    try {
      const headers = await getBearerHeaders()
      const res = await fetch("/api/payroll/totp", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "setup" }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || "Could not initialize Authenticator setup.")
      }
      setSetupData(data as TotpSetupResponse)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to start Authenticator setup.")
    } finally {
      setSetupLoading(false)
    }
  }, [getBearerHeaders])

  // Sync view whenever dialog opens
  useEffect(() => {
    if (!open) return
    setErrorMessage(null)
    setInfoMessage(null)
    setVerifyCode("")
    setConfirmCode("")
    setUseRecovery(false)
    setResetConfirming(false)

    if (!enrollment) {
      setView("enroll")
      void startEnrollment()
    } else if (mode === "manage") {
      setView("manage")
    } else {
      setView("verify")
    }
  }, [open, enrollment, mode, startEnrollment])

  // Live RFC 6238 30-second countdown indicator
  useEffect(() => {
    if (!open) return
    const tick = () => {
      const remaining = 30 - (Math.floor(Date.now() / 1000) % 30)
      setSecondsLeft(remaining)
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [open])

  const persistEnrollment = useCallback(
    async (nextEnrollment: PayrollTotpEnrollment | null) => {
      const uid = profile?.uid || getFirebaseAuth().currentUser?.uid
      if (!uid) throw new Error("Unable to resolve signed-in user.")
      await saveSettings(`user_${uid}`, "user", { payrollTotp: nextEnrollment })
      onEnrollmentChange(nextEnrollment)
    },
    [profile?.uid, onEnrollmentChange],
  )

  const handleConfirmEnrollment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!setupData) return
    const cleaned = confirmCode.replace(/\s+/g, "")
    if (!/^\d{6}$/.test(cleaned)) {
      setErrorMessage("Enter the 6-digit numeric code shown in your Authenticator app.")
      return
    }

    setConfirming(true)
    setErrorMessage(null)
    try {
      const headers = await getBearerHeaders()
      const res = await fetch("/api/payroll/totp", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "confirm",
          setupEnvelope: setupData.setupEnvelope,
          code: cleaned,
          recoveryCodeHashes: setupData.recoveryCodeHashes,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || "Code verification failed.")
      }

      const confirmed = data as TotpConfirmResponse
      await persistEnrollment(confirmed.enrollment)

      await createAuditLog({
        eventType: "Payroll 2FA Enrolled",
        description: `Enrolled Authenticator App 2FA (TOTP) for ${confirmed.enrollment.accountEmail} with ${confirmed.enrollment.recoveryCodeHashes.length} backup recovery codes.`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      setSetupData(null)
      onVerified(confirmed.verifiedUntil, "totp")
      onOpenChange(false)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not confirm Authenticator setup.")
    } finally {
      setConfirming(false)
    }
  }

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!enrollment) return

    const trimmed = verifyCode.trim()
    if (!useRecovery && !/^\d{6}$/.test(trimmed.replace(/\s+/g, ""))) {
      setErrorMessage("Please enter the 6-digit code from your Authenticator app.")
      return
    }
    if (useRecovery && trimmed.replace(/[^A-Za-z0-9]/g, "").length < 8) {
      setErrorMessage("Enter a valid backup recovery code (e.g. XXXXX-XXXXX).")
      return
    }

    setVerifying(true)
    setErrorMessage(null)
    setInfoMessage(null)
    try {
      const headers = await getBearerHeaders()
      const res = await fetch("/api/payroll/totp", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "verify",
          enrollment,
          code: trimmed,
          isRecoveryCode: useRecovery,
        }),
      })
      const data = (await res.json()) as TotpVerifyResponse

      if (data.updatedEnrollment) {
        await persistEnrollment(data.updatedEnrollment).catch(() => {})
      }

      if (!res.ok || !data.verified) {
        await createAuditLog({
          eventType: "Payroll 2FA Failed",
          description: data.lockedUntil
            ? `Payroll 2FA locked for 15 minutes after repeated failed attempts${actionLabel ? ` (${actionLabel})` : ""}.`
            : `Failed ${useRecovery ? "backup recovery code" : "Authenticator TOTP"} check${actionLabel ? ` for ${actionLabel}` : ""}.`,
          userRole: profile?.role,
          userName: profile?.name,
          userEmail: profile?.email,
        }).catch(() => {})

        setErrorMessage(data.error || "Verification failed. Please check the code and try again.")
        return
      }

      await createAuditLog({
        eventType: "Payroll 2FA Verified",
        description: `Verified via ${data.method === "recovery" ? "single-use Backup Recovery Code" : "Authenticator App (TOTP)"}${actionLabel ? ` to authorize: ${actionLabel}` : ""}.`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      onVerified(
        data.verifiedUntil || new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        data.method || "totp",
      )
      onOpenChange(false)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not verify 2FA code.")
    } finally {
      setVerifying(false)
    }
  }

  const handleDisable2FA = async () => {
    setResetting(true)
    setErrorMessage(null)
    try {
      await persistEnrollment(null)
      await createAuditLog({
        eventType: "Payroll 2FA Reset",
        description: `Removed Payroll Authenticator 2FA enrollment for ${profile?.email || "account"}. Re-enrollment required before next sensitive payroll action.`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})
      setResetConfirming(false)
      setView("enroll")
      void startEnrollment()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not reset 2FA enrollment.")
    } finally {
      setResetting(false)
    }
  }

  const handleCopyText = async (text: string, which: "key" | "recovery") => {
    try {
      await navigator.clipboard.writeText(text)
      if (which === "key") {
        setCopiedKey(true)
        setTimeout(() => setCopiedKey(false), 2000)
      } else {
        setCopiedRecovery(true)
        setTimeout(() => setCopiedRecovery(false), 2000)
      }
    } catch {
      setErrorMessage("Could not access clipboard. Please copy manually.")
    }
  }

  const handleDownloadRecoveryCodes = () => {
    if (!setupData) return
    const content = [
      "ECG Accra West Region — Payroll Authenticator 2FA Backup Recovery Codes",
      `Account: ${setupData.accountEmail}`,
      `Generated: ${new Date().toLocaleString()}`,
      "",
      "Each code can be used ONCE if you lose access to your Authenticator app.",
      "Store this file in a secure password manager or offline vault:",
      "",
      ...setupData.recoveryCodes.map((code, idx) => `${idx + 1}. ${code}`),
      "",
    ].join("\n")

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `ecg-payroll-2fa-recovery-codes-${new Date().toISOString().split("T")[0]}.txt`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    setSavedCodesAck(true)
  }

  const lockedUntilMs = enrollment?.lockedUntil ? Date.parse(enrollment.lockedUntil) : 0
  const isLocked = Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now()
  const lockMinutesLeft = isLocked ? Math.max(1, Math.ceil((lockedUntilMs - Date.now()) / 60000)) : 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto">
        {view === "enroll" && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-navy">
                <Smartphone className="h-5 w-5 text-steel-blue" />
                Set Up Authenticator App 2FA
              </DialogTitle>
              <DialogDescription>
                Scan this QR code with Google Authenticator, Microsoft Authenticator, Authy, or Apple Passwords to protect sensitive payroll actions.
              </DialogDescription>
            </DialogHeader>

            {setupLoading ? (
              <div className="flex flex-col items-center justify-center py-10 gap-3 text-sm text-muted-foreground">
                <RefreshCw className="h-6 w-6 animate-spin text-steel-blue" />
                Generating encrypted Authenticator key...
              </div>
            ) : setupData ? (
              <form onSubmit={(e) => void handleConfirmEnrollment(e)} className="space-y-4">
                <div className="rounded-lg border border-steel-blue/30 bg-blue-50/40 p-4 flex flex-col sm:flex-row items-center gap-4">
                  <div className="bg-white p-2 rounded-lg border shadow-sm shrink-0">
                    <img
                      src={setupData.qrCodeDataUrl}
                      alt="Authenticator QR Code"
                      className="h-44 w-44"
                    />
                  </div>
                  <div className="space-y-2 text-sm flex-1 min-w-0">
                    <p className="font-semibold text-navy">1. Scan QR or enter setup key</p>
                    <p className="text-xs text-muted-foreground">
                      Open your Authenticator app, tap <strong>+</strong> (Add account), and scan this QR code.
                    </p>
                    <div className="pt-1">
                      <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground block mb-1">
                        Manual Setup Key
                      </span>
                      <div className="flex items-center gap-1.5">
                        <code className="flex-1 rounded bg-white border px-2 py-1.5 font-mono text-xs text-navy break-all">
                          {setupData.formattedManualKey}
                        </code>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-8 w-8 shrink-0"
                          onClick={() => void handleCopyText(setupData.manualKey, "key")}
                          title="Copy manual setup key"
                        >
                          {copiedKey ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5" />
                      2. Save One-Time Backup Recovery Codes
                    </p>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-xs bg-white"
                        onClick={() => {
                          void handleCopyText(setupData.recoveryCodes.join("\n"), "recovery")
                          setSavedCodesAck(true)
                        }}
                      >
                        {copiedRecovery ? <Check className="mr-1 h-3 w-3 text-green-600" /> : <Copy className="mr-1 h-3 w-3" />}
                        Copy
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-xs bg-white"
                        onClick={handleDownloadRecoveryCodes}
                      >
                        <Download className="mr-1 h-3 w-3" />
                        Download
                      </Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {setupData.recoveryCodes.map((code) => (
                      <code
                        key={code}
                        className="rounded bg-white/90 border border-amber-200 px-2 py-1 text-center font-mono text-xs text-slate-800"
                      >
                        {code}
                      </code>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-xs text-amber-900 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={savedCodesAck}
                      onChange={(e) => setSavedCodesAck(e.target.checked)}
                      className="rounded border-amber-400"
                    />
                    I have saved these backup codes in a safe place (shown only once).
                  </label>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="totp-confirm-code" className="text-sm font-semibold text-navy">
                      3. Enter 6-Digit Code to Activate
                    </Label>
                    <span className="text-xs text-muted-foreground">
                      Refreshes in {secondsLeft}s
                    </span>
                  </div>
                  <Input
                    id="totp-confirm-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={7}
                    placeholder="000 000"
                    value={confirmCode}
                    onChange={(e) => setConfirmCode(e.target.value.replace(/[^\d\s]/g, ""))}
                    className="text-center font-mono text-xl tracking-[0.35em] h-12"
                  />
                  <div className="h-1 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-steel-blue transition-all duration-1000"
                      style={{ width: `${(secondsLeft / 30) * 100}%` }}
                    />
                  </div>
                </div>

                {errorMessage && (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="bg-steel-blue hover:bg-steel-blue/90"
                    disabled={confirming || !savedCodesAck || confirmCode.replace(/\s+/g, "").length < 6}
                  >
                    {confirming ? "Verifying..." : "Verify & Enable 2FA"}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-3 py-4">
                {errorMessage && (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {errorMessage}
                  </div>
                )}
                <Button variant="outline" onClick={() => void startEnrollment()}>
                  Retry Setup
                </Button>
              </div>
            )}
          </>
        )}

        {view === "verify" && enrollment && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-navy">
                <ShieldCheck className="h-5 w-5 text-steel-blue" />
                Authenticator 2FA Verification
              </DialogTitle>
              <DialogDescription>
                {actionLabel
                  ? `Confirm your identity with your Authenticator app to continue: ${actionLabel}.`
                  : "Enter the 6-digit code from your Authenticator app to unlock Payroll actions for 15 minutes."}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={(e) => void handleVerify(e)} className="space-y-4 pt-1">
              {isLocked && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
                  <Lock className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Verification temporarily locked</p>
                    <p className="mt-0.5">
                      Too many incorrect codes were entered. Try again in approximately {lockMinutesLeft} minute{lockMinutesLeft === 1 ? "" : "s"}.
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="totp-verify-code" className="text-sm font-medium text-navy">
                    {useRecovery ? "Backup Recovery Code" : "6-Digit Authenticator Code"}
                  </Label>
                  {!useRecovery && (
                    <span className="text-xs text-muted-foreground">
                      Next code in {secondsLeft}s
                    </span>
                  )}
                </div>

                <Input
                  id="totp-verify-code"
                  autoFocus
                  disabled={isLocked || verifying}
                  inputMode={useRecovery ? "text" : "numeric"}
                  autoComplete="one-time-code"
                  maxLength={useRecovery ? 14 : 7}
                  placeholder={useRecovery ? "XXXXX-XXXXX" : "000 000"}
                  value={verifyCode}
                  onChange={(e) =>
                    setVerifyCode(
                      useRecovery
                        ? e.target.value.toUpperCase()
                        : e.target.value.replace(/[^\d\s]/g, ""),
                    )
                  }
                  className={
                    useRecovery
                      ? "text-center font-mono text-lg tracking-widest h-12"
                      : "text-center font-mono text-2xl tracking-[0.4em] h-12"
                  }
                />

                {!useRecovery && (
                  <div className="h-1 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-steel-blue transition-all duration-1000"
                      style={{ width: `${(secondsLeft / 30) * 100}%` }}
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  className="text-steel-blue hover:underline font-medium"
                  onClick={() => {
                    setUseRecovery((prev) => !prev)
                    setVerifyCode("")
                    setErrorMessage(null)
                  }}
                >
                  {useRecovery
                    ? "Use 6-digit Authenticator code instead"
                    : `Lost phone? Use a backup recovery code (${enrollment.recoveryCodeHashes.length} left)`}
                </button>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-navy hover:underline"
                  onClick={() => setView("manage")}
                >
                  Manage 2FA
                </button>
              </div>

              {errorMessage && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {infoMessage && (
                <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                  {infoMessage}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="bg-steel-blue hover:bg-steel-blue/90"
                  disabled={isLocked || verifying || verifyCode.trim().length < 6}
                >
                  {verifying ? "Verifying..." : "Verify & Continue"}
                </Button>
              </div>
            </form>
          </>
        )}

        {view === "manage" && enrollment && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-navy">
                <ShieldCheck className="h-5 w-5 text-green-600" />
                Payroll Authenticator 2FA Settings
              </DialogTitle>
              <DialogDescription>
                Your account is protected by RFC 6238 Authenticator App two-factor authentication.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 pt-1">
              <div className="rounded-lg border border-green-200 bg-green-50/70 p-4 space-y-1.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-green-900">Status</span>
                  <span className="text-xs font-semibold text-green-700 bg-white border border-green-200 px-2 py-0.5 rounded">
                    Active (TOTP)
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-green-900/90">
                  <span>Account</span>
                  <span className="font-mono">{enrollment.accountEmail}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-green-900/90">
                  <span>Enrolled On</span>
                  <span>{new Date(enrollment.enrolledAt).toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-green-900/90">
                  <span>Remaining Backup Codes</span>
                  <span className="font-semibold">{enrollment.recoveryCodeHashes.length} of 8</span>
                </div>
              </div>

              {errorMessage && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {errorMessage}
                </div>
              )}

              <div className="space-y-2">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => {
                    setView("enroll")
                    void startEnrollment()
                  }}
                >
                  <RefreshCw className="mr-2 h-4 w-4 text-steel-blue" />
                  Rotate Secret / Pair New Authenticator Device
                </Button>

                {!resetConfirming ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full justify-start text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200"
                    onClick={() => setResetConfirming(true)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Remove Current 2FA Enrollment
                  </Button>
                ) : (
                  <div className="rounded-md border border-red-200 bg-red-50 p-3 space-y-2">
                    <p className="text-xs text-red-800">
                      Removing your current Authenticator key will immediately require fresh 2FA setup before any payroll action can be authorized.
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setResetConfirming(false)}
                        disabled={resetting}
                      >
                        Keep Active
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => void handleDisable2FA()}
                        disabled={resetting}
                      >
                        {resetting ? "Removing..." : "Confirm Remove"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-1">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Close
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
