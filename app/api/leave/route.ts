import type { NextRequest } from "next/server"
import { proxyToExpress } from "@/lib/express-proxy"

export const GET = (req: NextRequest) => proxyToExpress(req, ["leave"])
export const POST = (req: NextRequest) => proxyToExpress(req, ["leave"])
export const PUT = (req: NextRequest) => proxyToExpress(req, ["leave"])
