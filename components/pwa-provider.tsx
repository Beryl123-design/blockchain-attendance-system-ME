"use client"

import { useEffect } from "react"
import { WifiOff } from "lucide-react"
import { useOnlineStatus } from "@/hooks/use-pwa-install"

export function PwaProvider() {
  const isOnline = useOnlineStatus()

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return
    const registerSw = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {
          // Ignore registration failures in restricted embedded frames
        })
    }
    if (document.readyState === "complete") {
      registerSw()
    } else {
      window.addEventListener("load", registerSw, { once: true })
      return () => window.removeEventListener("load", registerSw)
    }
  }, [])

  if (isOnline) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Offline Mode — Reconnect to sync live attendance records.</span>
    </div>
  )
}
