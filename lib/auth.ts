import { getAuthCookie, removeAuthCookie, type AuthData } from "@/lib/auth-cookies"

export async function getCurrentUser(): Promise<AuthData | null> {
  return getAuthCookie()
}

export async function logout(): Promise<void> {
  await removeAuthCookie()
}
