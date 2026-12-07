import { NextResponse, type NextRequest } from "next/server"
import {
  anchorAttendanceHashOnChain,
  isValidBytes32,
  verifyFirebaseBearerToken,
} from "@/lib/ethereum"
import { isRateLimited } from "@/lib/rate-limiter"

export async function POST(request: NextRequest) {
  const user = await verifyFirebaseBearerToken(request.headers.get("authorization"))
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  // Cap on-chain anchor requests per user to prevent gas drainage
  if (isRateLimited(`anchor:${user.uid}`, 15, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Rate limit exceeded for anchoring requests" }, { status: 429 })
  }

  try {
    const body = await request.json()
    const recordHash = typeof body?.recordHash === "string" ? body.recordHash.trim() : ""
    if (!isValidBytes32(recordHash)) {
      return NextResponse.json({ error: "Valid 32-byte 0x-prefixed recordHash is required" }, { status: 400 })
    }

    const result = await anchorAttendanceHashOnChain(recordHash)
    return NextResponse.json(result)
  } catch (error) {
    console.error("Anchor endpoint error:", error)
    return NextResponse.json({ error: "Failed to anchor attendance hash" }, { status: 500 })
  }
}
