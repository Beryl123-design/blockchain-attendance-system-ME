import { NextResponse, type NextRequest } from "next/server"
import { setAuthCookie, removeAuthCookie } from "@/lib/auth-cookies"
import { validateCsrfToken } from "@/lib/csrf"
import { isRateLimited } from "@/lib/rate-limiter"
import { buildExpressTargetUrl } from "@/lib/express-proxy"

export async function POST(request: NextRequest) {
  const ipAddress = request.headers.get("x-forwarded-for") || "unknown"

  if (isRateLimited(`login:${ipAddress}`, 20, 15 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many login attempts. Please try again later." }, { status: 429 })
  }

  if (!(await validateCsrfToken(request))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const targetUrl = buildExpressTargetUrl(["auth", "login"])
  if (!targetUrl) {
    return NextResponse.json(
      { error: "Express authentication backend is not configured. Use Google Sign-In or set EXPRESS_API_URL." },
      { status: 503 },
    )
  }

  try {
    const body = await request.json()
    const upstream = await fetch(targetUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: body?.email, password: body?.password }),
      cache: "no-store",
    })

    const data = await upstream.json().catch(() => ({}))
    if (!upstream.ok) {
      return NextResponse.json({ error: data.error || "Invalid credentials" }, { status: upstream.status })
    }

    if (data.user) {
      await setAuthCookie({
        userId: String(data.user.id),
        email: String(data.user.email),
        role: String(data.user.role),
        name: String(data.user.name || data.user.email),
        expiresAt: Date.now() + 2 * 60 * 60 * 1000,
      })
    }

    return NextResponse.json(data)
  } catch (error) {
    console.error("Authentication proxy error:", error)
    return NextResponse.json({ error: "Authentication service unavailable" }, { status: 502 })
  }
}

export async function DELETE() {
  await removeAuthCookie()
  return NextResponse.json({ success: true })
}
