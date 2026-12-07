import { NextResponse, type NextRequest } from "next/server"
import { proxyToExpress } from "@/lib/express-proxy"
import {
  isValidBytes32,
  verifyAttendanceHashOnChain,
  verifyFirebaseBearerToken,
} from "@/lib/ethereum"

export async function GET(request: NextRequest) {
  return proxyToExpress(request, ["blockchain", "verify"])
}

export async function POST(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_API_MODE === "express") {
    return proxyToExpress(request, ["blockchain", "verify"])
  }

  const user = await verifyFirebaseBearerToken(request.headers.get("authorization"))
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const recordHash = typeof body?.recordHash === "string" ? body.recordHash.trim() : ""
    const txHash = typeof body?.txHash === "string" ? body.txHash.trim() : null

    if (!isValidBytes32(recordHash)) {
      return NextResponse.json({ error: "Valid 32-byte 0x-prefixed recordHash is required" }, { status: 400 })
    }

    const result = await verifyAttendanceHashOnChain(recordHash, txHash)
    return NextResponse.json(result)
  } catch (error) {
    console.error("Verify endpoint error:", error)
    return NextResponse.json({ error: "Failed to verify attendance record on-chain" }, { status: 500 })
  }
}
