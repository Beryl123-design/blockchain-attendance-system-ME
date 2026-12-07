import type { NextRequest } from "next/server"
import { proxyToExpress } from "@/lib/express-proxy"

export const GET = (req: NextRequest) => proxyToExpress(req, ["users"])
export const POST = (req: NextRequest) => proxyToExpress(req, ["users"])
export const PUT = (req: NextRequest) => proxyToExpress(req, ["users"])
export const DELETE = (req: NextRequest) => proxyToExpress(req, ["users"])
