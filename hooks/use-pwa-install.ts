"use client"

import { useEffect, useState, useCallback } from "react"

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>
}

// Keep a module-level reference so navigating between login & dashboard never loses an early prompt event
let cachedDeferredPrompt: BeforeInstallPromptEvent | null = null
const listeners = new Set<(prompt: BeforeInstallPromptEvent | null) => void>()

function broadcastPrompt(prompt: BeforeInstallPromptEvent | null) {
  cachedDeferredPrompt = prompt
  listeners.forEach((fn) => fn(prompt))
}

let globalListenersBound = false

function ensureGlobalPwaListeners() {
  if (globalListenersBound || typeof window === "undefined") return
  globalListenersBound = true

  window.addEventListener("beforeinstallprompt", (e: Event) => {
    e.preventDefault()
    broadcastPrompt(e as BeforeInstallPromptEvent)
  })

  window.addEventListener("appinstalled", () => {
    broadcastPrompt(null)
  })
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => cachedDeferredPrompt)
  const [isInstalled, setIsInstalled] = useState(false)
  const [isIOS, setIsIOS] = useState(false)
  const [isInIframe, setIsInIframe] = useState(false)

  useEffect(() => {
    ensureGlobalPwaListeners()

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    setIsInstalled(isStandalone)

    const ua = window.navigator.userAgent.toLowerCase()
    const iOSDevice = /iphone|ipad|ipod/.test(ua) || (ua.includes("mac") && navigator.maxTouchPoints > 1)
    setIsIOS(iOSDevice)

    try {
      setIsInIframe(window.self !== window.top)
    } catch {
      setIsInIframe(true)
    }

    setDeferredPrompt(cachedDeferredPrompt)
    const listener = (prompt: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(prompt)
      if (!prompt && window.matchMedia("(display-mode: standalone)").matches) {
        setIsInstalled(true)
      }
    }
    listeners.add(listener)

    const handleInstalled = () => {
      setIsInstalled(true)
      setDeferredPrompt(null)
    }
    window.addEventListener("appinstalled", handleInstalled)

    return () => {
      listeners.delete(listener)
      window.removeEventListener("appinstalled", handleInstalled)
    }
  }, [])

  const install = useCallback(async () => {
    if (!deferredPrompt) return false
    try {
      await deferredPrompt.prompt()
      const { outcome } = await deferredPrompt.userChoice
      if (outcome === "accepted") {
        setIsInstalled(true)
        broadcastPrompt(null)
        return true
      }
      return false
    } catch {
      return false
    }
  }, [deferredPrompt])

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isInIframe,
    install,
  }
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(true)

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true)
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
    }
  }, [])

  return isOnline
}
