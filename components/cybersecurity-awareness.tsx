"use client"

import { useState, useEffect, useRef } from "react"
import { Shield, X, ChevronDown, AlertTriangle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { getBulletins } from "@/lib/api-client"

interface CybersecurityAwarenessProps {
  className?: string
}

const defaultTips = [
  "Always lock your computer when you step away from your desk.",
  "Use strong, unique passwords and verified sign-in for your accounts.",
  "Be cautious of suspicious emails and verify sender addresses before clicking links.",
  "Report any suspicious attendance or account activities to IT security immediately.",
]

export function CybersecurityAwareness({ className }: CybersecurityAwarenessProps) {
  const [isVisible, setIsVisible] = useState(false)
  const [isMinimized, setIsMinimized] = useState(false)
  const [currentTipIndex, setCurrentTipIndex] = useState(0)
  const [isDismissed, setIsDismissed] = useState(false)
  const [tips, setTips] = useState<string[]>(defaultTips)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    void getBulletins()
      .then((res) => {
        if (res.bulletins.length > 0) {
          setTips(res.bulletins.map((b) => `${b.title}: ${b.content}`))
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const isLoginPage =
      window.location.pathname === "/" ||
      window.location.pathname.includes("/login") ||
      window.location.pathname.includes("/sign-in")

    if (isLoginPage || isDismissed) {
      setIsVisible(false)
      return
    }

    const showTimer = setTimeout(() => {
      setIsVisible(true)
    }, 5000)

    const rotationTimer = setInterval(() => {
      setCurrentTipIndex((prevIndex) => (prevIndex + 1) % tips.length)
    }, 30000)

    timerRef.current = setTimeout(() => {
      setIsMinimized(true)
    }, 60000)

    return () => {
      clearTimeout(showTimer)
      clearInterval(rotationTimer)
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [isDismissed, tips.length])

  const handleDismiss = () => {
    setIsDismissed(true)
    setIsVisible(false)
  }

  const handleToggleMinimize = () => {
    setIsMinimized((prev) => !prev)
    if (timerRef.current) clearTimeout(timerRef.current)
  }

  if (!isVisible || isDismissed) return null

  return (
    <div
      className={cn(
        "fixed transition-all duration-300 ease-in-out z-50",
        isMinimized ? "bottom-4 right-4 w-auto max-w-[300px]" : "bottom-4 right-4 w-full max-w-[400px]",
        className,
      )}
    >
      {isMinimized ? (
        <Button
          onClick={handleToggleMinimize}
          className="flex items-center gap-2 bg-navy text-white hover:bg-navy/90 shadow-lg"
        >
          <Shield className="h-4 w-4" />
          <span className="sr-only md:not-sr-only md:inline">Security Tip</span>
          <Badge variant="outline" className="bg-steel-blue text-white border-white ml-1">
            <AlertTriangle className="h-3 w-3 mr-1" />
            <span className="text-xs">New</span>
          </Badge>
        </Button>
      ) : (
        <Card className="border-slate-200 shadow-xl bg-white overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 py-3 px-4 bg-navy text-white rounded-t-lg">
            <CardTitle className="text-sm font-semibold text-white flex items-center gap-2">
              <Shield className="h-4 w-4 text-sky-300 shrink-0" />
              <span>Security Tip</span>
            </CardTitle>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-white/90 hover:bg-white/15 hover:text-white"
                onClick={handleToggleMinimize}
                aria-label="Minimize"
              >
                <ChevronDown className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-white/90 hover:bg-white/15 hover:text-white"
                onClick={handleDismiss}
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-4">
            <p className="text-sm leading-relaxed text-slate-800">{tips[currentTipIndex % tips.length]}</p>
          </CardContent>
          <CardFooter className="flex justify-between items-center px-4 py-2.5 bg-slate-50 border-t border-slate-100 text-xs text-slate-600 rounded-b-lg">
            <span className="tabular-nums">
              Tip {(currentTipIndex % tips.length) + 1} of {tips.length}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setCurrentTipIndex((prevIndex) => (prevIndex - 1 + tips.length) % tips.length)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setCurrentTipIndex((prevIndex) => (prevIndex + 1) % tips.length)}
              >
                Next
              </Button>
            </div>
          </CardFooter>
        </Card>
      )}
    </div>
  )
}
