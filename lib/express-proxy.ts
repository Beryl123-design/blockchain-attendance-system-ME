import { NextResponse, type NextRequest } from "next/server"

const EXPRESS_API_URL = process.env.EXPRESS_API_URL?.replace(/\/+$/, "") || ""

export function buildExpressTargetUrl(pathSegments: string[], search = ""): string | null {
  if (!EXPRESS_API_URL) return null
  try {
    const base = new URL(EXPRESS_API_URL)
    if (base.protocol !== "http:" && base.protocol !== "https:") {
      return null
    }
    const safePath = pathSegments
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join("/")
    return `${base.origin}/api/${safePath}${search}`
  } catch {
    return null
  }
}

export async function proxyToExpress(request: NextRequest, pathSegments: string[]): Promise<NextResponse> {
  const targetUrl = buildExpressTargetUrl(pathSegments, new URL(request.url).search)

  if (!targetUrl) {
    return NextResponse.json(
      { error: "Express API backend URL is not configured (set EXPRESS_API_URL)." },
      { status: 503 },
    )
  }

  try {
    const forwardHeaders = new Headers()
    const contentType = request.headers.get("content-type")
    const authorization = request.headers.get("authorization")
    if (contentType) forwardHeaders.set("content-type", contentType)
    if (authorization) forwardHeaders.set("authorization", authorization)

    const hasBody = !["GET", "HEAD"].includes(request.method.toUpperCase())
    const body = hasBody ? await request.text() : undefined

    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body,
      cache: "no-store",
    })

    const responseText = await upstream.text()
    return new NextResponse(responseText, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") || "application/json",
      },
    })
  } catch (error) {
    console.error("Express API proxy error:", error)
    return NextResponse.json(
      { error: "Unable to reach Express API backend" },
      { status: 502 },
    )
  }
}
