import type { NextRequest } from "next/server"
import { proxyToExpress } from "@/lib/express-proxy"

export const GET = (req: NextRequest) => proxyToExpress(req, ["bulletins"])
export const POST = (req: NextRequest) => proxyToExpress(req, ["bulletins"])
export const DELETE = (req: NextRequest) => proxyToExpress(req, ["bulletins"])
