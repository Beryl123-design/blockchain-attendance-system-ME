"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { AdminDashboard } from "@/components/admin-dashboard"
import { AdminRoleMonitor } from "@/components/admin-role-monitor"
import { EmployeeDashboard } from "@/components/employee-dashboard"
import { HRDashboard } from "@/components/hr-dashboard"
import { SupervisorDashboard } from "@/components/supervisor-dashboard"
import { useAuth } from "@/components/auth-provider"
import type { AppUser } from "@/lib/api-client"
import { Button } from "@/components/ui/button"

const ROLES: { value: AppUser["role"]; label: string }[] = [
  { value: "admin", label: "Admin" },
  { value: "hr", label: "HR" },
  { value: "supervisor", label: "Supervisor" },
  { value: "employee", label: "Employee" },
]

export default function DashboardWrapper() {
  const router = useRouter()
  const { authReady, loading, firebaseUser, profile, activeRole, setPreviewRole } = useAuth()

  useEffect(() => {
    if (authReady && !loading && !firebaseUser && !profile) {
      router.replace("/")
    }
  }, [authReady, loading, firebaseUser, profile, router])

  if (!authReady || loading || !profile || !activeRole) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-light-gray">
        <div className="text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-steel-blue border-t-transparent mx-auto mb-3" />
          <p className="text-sm text-navy font-medium">Loading dashboard...</p>
        </div>
      </div>
    )
  }

  const renderDashboard = () => {
    if (profile.role === "admin") {
      if (activeRole === "admin") return <AdminDashboard onSwitchView={(role) => setPreviewRole(role)} />
      return <AdminRoleMonitor roleView={activeRole} onReturnToAdmin={() => setPreviewRole(null)} />
    }
    if (activeRole === "hr") return <HRDashboard />
    if (activeRole === "supervisor") return <SupervisorDashboard />
    return <EmployeeDashboard />
  }

  return (
    <div className="min-h-screen flex flex-col">
      {profile.role === "admin" && (
        <div className="bg-navy text-white px-4 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2 border-b border-white/10">
          <span>
            Signed in as <strong className="font-semibold">{profile.name}</strong> ({profile.email})
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-white/70 mr-1">Dashboard view:</span>
            {ROLES.map((r) => (
              <Button
                key={r.value}
                type="button"
                size="sm"
                variant={activeRole === r.value ? "secondary" : "ghost"}
                className={`h-6 px-2 text-xs ${
                  activeRole === r.value
                    ? "bg-white text-navy hover:bg-white/90"
                    : "text-white/80 hover:text-white hover:bg-white/10"
                }`}
                onClick={() => setPreviewRole(r.value === "admin" ? null : r.value)}
              >
                {r.label}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="flex-1">{renderDashboard()}</div>
    </div>
  )
}
