import { getAuthCookie } from "@/lib/auth-cookies"

export async function getServerSession() {
  return getAuthCookie()
}
