"use client"

import { useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/components/auth-provider"

export function SessionManager() {
  const router = useRouter()
  const { profile, signOutUser } = useAuth()
  const lastActivityRef = useRef<number>(Date.now())
  const inactivityTimeout = 30 * 60 * 1000 // 30 minutes

  useEffect(() => {
    const updateActivity = () => {
      lastActivityRef.current = Date.now()
    }
    updateActivity()

    window.addEventListener("mousemove", updateActivity)
    window.addEventListener("keydown", updateActivity)
    window.addEventListener("click", updateActivity)
    window.addEventListener("scroll", updateActivity)

    return () => {
      window.removeEventListener("mousemove", updateActivity)
      window.removeEventListener("keydown", updateActivity)
      window.removeEventListener("click", updateActivity)
      window.removeEventListener("scroll", updateActivity)
    }
  }, [])

  useEffect(() => {
    if (!profile) return

    const interval = setInterval(async () => {
      if (Date.now() - lastActivityRef.current > inactivityTimeout) {
        await signOutUser()
        router.replace("/")
      }
    }, 60000)

    return () => clearInterval(interval)
  }, [profile, signOutUser, router])

  return null
}
