import crypto from "crypto"
import { cookies, headers } from "next/headers"
import type { ResponseCookie } from "next/dist/compiled/@edge-runtime/cookies"

export const AUTH_COOKIE_NAME = "auth_session"
export const REFRESH_COOKIE_NAME = "refresh_token"
export const DEFAULT_SESSION_EXPIRY = 60 * 60 * 2 // 2 hours in seconds
export const EXTENDED_SESSION_EXPIRY = 60 * 60 * 24 * 7 // 7 days in seconds

export type AuthData = {
  userId: string
  email: string
  role: string
  name: string
  expiresAt: number
}

// Lazily initialized per-process fallback secret if SESSION_SECRET env var is not configured
let runtimeFallbackSecret: string | null = null

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET || process.env.JWT_SECRET
  if (configured) return configured
  if (!runtimeFallbackSecret) {
    runtimeFallbackSecret = crypto.randomBytes(32).toString("hex")
  }
  return runtimeFallbackSecret
}

export function signAuthPayload(authData: AuthData): string {
  const payloadB64 = Buffer.from(JSON.stringify(authData), "utf8").toString("base64url")
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payloadB64)
    .digest("base64url")
  return `${payloadB64}.${sig}`
}

export function verifyAuthPayload(token: string): AuthData | null {
  if (!token || !token.includes(".")) return null
  const parts = token.split(".")
  if (parts.length !== 2) return null

  const [payloadB64, providedSig] = parts
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payloadB64)
    .digest("base64url")

  const providedBuf = Buffer.from(providedSig)
  const expectedBuf = Buffer.from(expectedSig)
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return null
  }

  try {
    const authData = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as AuthData
    if (!authData || !authData.userId || typeof authData.expiresAt !== "number") {
      return null
    }
    if (authData.expiresAt < Date.now()) {
      return null
    }
    return authData
  } catch {
    return null
  }
}

async function isHttpsRequest(): Promise<boolean> {
  const reqHeaders = await headers()
  const proto = reqHeaders.get("x-forwarded-proto")
  return proto === "https" || process.env.NODE_ENV === "production"
}

export async function setAuthCookie(authData: AuthData, rememberMe = false): Promise<void> {
  const isHttps = await isHttpsRequest()
  const cookieOptions: Partial<ResponseCookie> = {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? "none" : "lax",
    maxAge: rememberMe ? EXTENDED_SESSION_EXPIRY : DEFAULT_SESSION_EXPIRY,
    path: "/",
  }

  const cookieStore = await cookies()
  cookieStore.set(AUTH_COOKIE_NAME, signAuthPayload(authData), cookieOptions)
}

export async function getAuthCookie(): Promise<AuthData | null> {
  const cookieStore = await cookies()
  const cookie = cookieStore.get(AUTH_COOKIE_NAME)

  if (!cookie) {
    return null
  }

  return verifyAuthPayload(cookie.value)
}

export async function removeAuthCookie(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(AUTH_COOKIE_NAME)
}

export async function refreshAuthCookie(authData: AuthData, rememberMe = false): Promise<void> {
  const expiryTime = rememberMe
    ? Date.now() + EXTENDED_SESSION_EXPIRY * 1000
    : Date.now() + DEFAULT_SESSION_EXPIRY * 1000

  const updatedAuthData = {
    ...authData,
    expiresAt: expiryTime,
  }

  await setAuthCookie(updatedAuthData, rememberMe)
}

export function isSessionExpiringSoon(authData: AuthData): boolean {
  const fiveMinutesInMs = 5 * 60 * 1000
  return authData.expiresAt - Date.now() < fiveMinutesInMs
}
