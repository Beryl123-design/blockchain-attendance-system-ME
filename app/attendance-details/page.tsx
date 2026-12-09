"use client"

import { useEffect } from "react"

export default function AttendanceDetailsPage() {
  useEffect(() => {
    window.location.replace("/dashboard")
  }, [])

  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <div className="mb-4 text-4xl font-bold text-navy">Redirecting...</div>
        <p className="text-muted-foreground">Please wait while we redirect you to the dashboard.</p>
      </div>
    </div>
  )
}
