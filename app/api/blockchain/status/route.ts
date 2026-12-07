import { NextResponse, type NextRequest } from "next/server"
import { getEthereumStatus, verifyFirebaseBearerToken } from "@/lib/ethereum"
import { proxyToExpress } from "@/lib/express-proxy"

export async function GET(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_API_MODE === "express") {
    return proxyToExpress(request, ["blockchain", "status"])
  }

  const user = await verifyFirebaseBearerToken(request.headers.get("authorization"))
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const status = await getEthereumStatus()
  return NextResponse.json(status)
}
