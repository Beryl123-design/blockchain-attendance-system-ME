import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { AUTH_COOKIE_NAME, verifyAuthPayload, type AuthData } from "./auth-cookies"
import { type Permission, hasPermission } from "./rbac"

export type AuthenticatedHandler = (req: NextRequest, session: AuthData) => Promise<NextResponse>

export function withAuth(handler: AuthenticatedHandler, requiredPermission?: Permission) {
  return async (req: NextRequest) => {
    const authCookie = req.cookies.get(AUTH_COOKIE_NAME)

    if (!authCookie) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const session = verifyAuthPayload(authCookie.value)
    if (!session) {
      return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 })
    }

    if (requiredPermission && !hasPermission(session.role, requiredPermission)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    return handler(req, session)
  }
}
