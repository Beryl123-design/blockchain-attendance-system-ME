"use client"

import { useEffect } from "react"
import dynamic from "next/dynamic"
import { useAuth } from "@/components/auth-provider"
import { type AppUser } from "@/lib/api-client"
import { isEffectiveHR } from "@/lib/departments"
import { Button } from "@/components/ui/button"

function DashboardLoadingFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-light-gray">
      <div className="text-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-steel-blue border-t-transparent mx-auto mb-3" />
        <p className="text-sm text-navy font-medium">Loading dashboard view...</p>
      </div>
    </div>
  )
}

const AdminDashboard = dynamic(
  () => import("@/components/admin-dashboard").then((mod) => mod.AdminDashboard),
  { ssr: false, loading: DashboardLoadingFallback },
)
const AdminRoleMonitor = dynamic(
  () => import("@/components/admin-role-monitor").then((mod) => mod.AdminRoleMonitor),
  { ssr: false, loading: DashboardLoadingFallback },
)
const EmployeeDashboard = dynamic(
  () => import("@/components/employee-dashboard").then((mod) => mod.EmployeeDashboard),
  { ssr: false, loading: DashboardLoadingFallback },
)
const HRDashboard = dynamic(
  () => import("@/components/hr-dashboard").then((mod) => mod.HRDashboard),
  { ssr: false, loading: DashboardLoadingFallback },
)
const SupervisorDashboard = dynamic(
  () => import("@/components/supervisor-dashboard").then((mod) => mod.SupervisorDashboard),
  { ssr: false, loading: DashboardLoadingFallback },
)
const CISODashboard = dynamic(
  () => import("@/components/ciso-dashboard").then((mod) => mod.CISODashboard),
  { ssr: false, loading: DashboardLoadingFallback },
)
const ExecutiveDashboard = dynamic(
  () => import("@/components/executive-dashboard").then((mod) => mod.ExecutiveDashboard),
  { ssr: false, loading: DashboardLoadingFallback },
)

const ROLES: { value: "admin" | "hr" | "supervisor" | "employee"; label: string }[] = [
  { value: "admin", label: "Admin" },
  { value: "hr", label: "HR" },
  { value: "supervisor", label: "Supervisor" },
  { value: "employee", label: "Employee" },
]

export default function DashboardWrapper() {
  const { authReady, loading, firebaseUser, profile, activeRole, setPreviewRole } = useAuth()

  useEffect(() => {
    if (authReady && !loading && !firebaseUser && !profile) {
      if (typeof window !== "undefined") {
        window.location.replace("/")
      }
    }
  }, [authReady, loading, firebaseUser, profile])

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
      const monitorRole: "hr" | "supervisor" | "employee" =
        activeRole === "hr" || activeRole === "supervisor" ? activeRole : "employee"
      return <AdminRoleMonitor roleView={monitorRole} onReturnToAdmin={() => setPreviewRole(null)} />
    }
    if (activeRole === "ciso") return <CISODashboard />
    if (activeRole === "md" || activeRole === "director") return <ExecutiveDashboard />
    if (isEffectiveHR(activeRole, profile.department)) return <HRDashboard />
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
