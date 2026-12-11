"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  Users,
  Clock,
  ShieldCheck,
  RefreshCw,
  ArrowLeft,
  Eye,
  ExternalLink,
  Calendar,
  DollarSign,
  Compass,
  Activity,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Search,
  LogOut,
  Loader2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { NotificationsPanel } from "@/components/notifications-panel"
import { SupervisorFieldInspector } from "@/components/supervisor-field-inspector"
import { toast } from "@/components/ui/use-toast"
import { cn } from "@/lib/utils"
import { useAuth } from "@/components/auth-provider"
import {
  getUsers,
  getAttendanceRecords,
  getLeaveApplications,
  getPayrolls,
  getAuditLogs,
  getSchedulePolicy,
  DEFAULT_SCHEDULE_POLICY,
  verifyAttendanceRecord,
  createAuditLog,
  type AppUser,
  type AttendanceRecord,
  type LeaveApplication,
  type PayrollRecord,
  type AuditLogRecord,
  type SchedulePolicy,
} from "@/lib/api-client"
import { shiftSpansBreakPeriod } from "@/lib/attendance-utils"

interface AdminRoleMonitorProps {
  roleView: "employee" | "hr" | "supervisor"
  onReturnToAdmin: () => void
}

const ROLE_META: Record<
  AdminRoleMonitorProps["roleView"],
  { title: string; subtitle: string; badge: string }
> = {
  employee: {
    title: "Employee Activity Oversight",
    subtitle: "Monitor employee login trails, clock-in/out records, break/overtime accuracy, and on-chain proofs",
    badge: "Monitoring: Employees",
  },
  hr: {
    title: "HR Operations Oversight",
    subtitle: "Audit HR officer activity, payroll batch runs, workforce onboarding, and leave governance",
    badge: "Monitoring: HR",
  },
  supervisor: {
    title: "Supervisor Operations Oversight",
    subtitle: "Inspect department supervisors, field GPS shift reviews, approval decisions, and team coverage",
    badge: "Monitoring: Supervisors",
  },
}

function formatDurationHm(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s === 0) return "0m"
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}h ${m.toString().padStart(2, "0")}m` : `${m}m`
}

function formatTimeShort(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

export function AdminRoleMonitor({ roleView, onReturnToAdmin }: AdminRoleMonitorProps) {
  const { profile, signOutUser, setSelectedUserDetail } = useAuth()

  const defaultTab =
    roleView === "employee" ? "attendance" : roleView === "hr" ? "payroll" : "field-oversight"
  const [activeTab, setActiveTab] = useState<string>(defaultTab)
  const [searchQuery, setSearchQuery] = useState("")
  const [loading, setLoading] = useState(true)
  const [verifyingId, setVerifyingId] = useState<string | null>(null)
  const [verifiedMap, setVerifiedMap] = useState<Record<string, { verified: boolean; anchoredOnChain: boolean }>>({})

  const [users, setUsers] = useState<AppUser[]>([])
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([])
  const [leaves, setLeaves] = useState<LeaveApplication[]>([])
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([])
  const [schedulePolicy, setSchedulePolicy] = useState<SchedulePolicy>(DEFAULT_SCHEDULE_POLICY)
  const [activeCardModal, setActiveCardModal] = useState<
    | null
    | "accounts"
    | "clocked_in_today"
    | "audit_events"
    | "flagged_checks"
    | "payroll_batches"
    | "pending_leaves"
    | "pending_field"
    | "active_field"
    | "supervisor_decisions"
  >(null)

  useEffect(() => {
    setActiveTab(roleView === "employee" ? "attendance" : roleView === "hr" ? "payroll" : "field-oversight")
    setSearchQuery("")
    setActiveCardModal(null)
  }, [roleView])

  const loadMonitorData = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const [usersData, attRes, leavesRes, payrollsData, logsData, policy] = await Promise.all([
        getUsers(profile),
        getAttendanceRecords({ allUsers: true }),
        getLeaveApplications({ allUsers: true }),
        getPayrolls().catch(() => [] as PayrollRecord[]),
        getAuditLogs({ allUsers: true, max: 60 }),
        getSchedulePolicy().catch(() => DEFAULT_SCHEDULE_POLICY),
      ])
      setUsers(usersData)
      setAttendance(attRes.records)
      setLeaves(leavesRes.applications)
      setPayrolls(payrollsData)
      setAuditLogs(logsData)
      setSchedulePolicy(policy)
    } catch (error) {
      console.error("Failed to load admin role monitor data:", error)
      toast({
        title: "Sync Error",
        description: "Could not refresh role monitoring records.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    void loadMonitorData()
  }, [loadMonitorData])

  const handleSignOut = async () => {
    if (profile) {
      await createAuditLog({
        eventType: "Logout",
        description: `${profile.name} signed out of the admin portal`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})
    }
    await signOutUser()
    if (typeof window !== "undefined") {
      window.location.replace("/")
    }
  }

  const handleViewUser = (user: AppUser) => {
    setSelectedUserDetail(user)
    if (typeof window !== "undefined") {
      window.location.assign(`/user-details?id=${encodeURIComponent(user.id)}`)
    }
  }

  const handleVerifyRecord = async (recordId: string) => {
    setVerifyingId(recordId)
    try {
      const res = await verifyAttendanceRecord(recordId)
      setVerifiedMap((prev) => ({
        ...prev,
        [recordId]: { verified: res.verified, anchoredOnChain: Boolean(res.anchoredOnChain) },
      }))
      toast({
        title: res.anchoredOnChain
          ? "Verified on Ethereum Sepolia"
          : res.verified
            ? "SHA-256 Verified"
            : "Integrity Mismatch",
        description: res.anchoredOnChain
          ? "Attendance hash confirmed on the Sepolia AttendanceRegistry contract."
          : res.verified
            ? "Record payload matches stored cryptographic hash."
            : "Warning: Record hash mismatch detected.",
        variant: res.verified ? "default" : "destructive",
      })
    } catch (error) {
      toast({
        title: "Verification Failed",
        description: error instanceof Error ? error.message : "Could not verify record.",
        variant: "destructive",
      })
    } finally {
      setVerifyingId(null)
    }
  }

  const today = new Date().toISOString().split("T")[0]
  const roleUsers = useMemo(() => users.filter((u) => u.role === roleView), [users, roleView])
  const roleUserIds = useMemo(() => new Set(roleUsers.flatMap((u) => [u.uid, u.id])), [roleUsers])

  const employeeAttendance = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const base =
      roleView === "employee"
        ? attendance.filter((r) => roleUserIds.size === 0 || roleUserIds.has(r.userId))
        : attendance
    if (!q) return base
    return base.filter((r) =>
      [r.userName, r.userEmail, r.department, r.date, r.location || "", r.checkOutLocation || ""]
        .join(" ")
        .toLowerCase()
        .includes(q),
    )
  }, [attendance, roleView, roleUserIds, searchQuery])

  const roleAuditLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const base = auditLogs.filter((log) => {
      const logRole = (log.userRole || "").toLowerCase()
      const evt = (log.eventType || "").toLowerCase()
      if (roleView === "hr") {
        return logRole === "hr" || evt.includes("payroll") || evt.includes("leave") || evt.includes("user")
      }
      if (roleView === "supervisor") {
        return logRole === "supervisor" || evt.includes("field") || evt.includes("emergency") || evt.includes("review") || evt.includes("inspection")
      }
      return (
        logRole === "employee" ||
        evt.includes("login") ||
        evt.includes("logout") ||
        evt.includes("attendance")
      )
    })
    if (!q) return base
    return base.filter((l) =>
      [l.userName, l.userEmail, l.eventType, l.description].join(" ").toLowerCase().includes(q),
    )
  }, [auditLogs, roleView, searchQuery])

  const todayAttendanceRecords = useMemo(
    () =>
      attendance.filter(
        (r) => r.date === today && (roleView !== "employee" || roleUserIds.size === 0 || roleUserIds.has(r.userId)),
      ),
    [attendance, today, roleView, roleUserIds],
  )

  const todayPresentCount = useMemo(
    () => new Set(todayAttendanceRecords.map((r) => r.userId)).size,
    [todayAttendanceRecords],
  )

  const flaggedRecords = useMemo(() => {
    const items: { record: AttendanceRecord; reasons: string[] }[] = []
    for (const r of attendance) {
      if (!r.checkOut) continue
      const reasons: string[] = []
      const start = new Date(r.checkIn)
      const end = new Date(r.checkOut)
      const grossSec = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000))
      const missingFieldGps =
        (r.dutyMode === "field_work" || r.clockOutMethod === "field") &&
        (typeof r.checkOutLatitude !== "number" || typeof r.checkOutLongitude !== "number")
      const unloggedBreakAcrossWindow =
        r.dutyMode !== "emergency_callout" &&
        (r.totalBreakTime || 0) === 0 &&
        (shiftSpansBreakPeriod(start, end, schedulePolicy) || grossSec >= 5 * 3600)

      if (missingFieldGps) reasons.push("Missing end-of-day field GPS coordinates")
      if (unloggedBreakAcrossWindow) reasons.push("No 1h break deducted on shift spanning break period")
      if (grossSec > 12 * 3600) reasons.push("Extended shift exceeding 12 hours")

      if (reasons.length > 0) {
        items.push({ record: r, reasons })
      }
    }
    return items
  }, [attendance, schedulePolicy])

  const anomalyCount = flaggedRecords.length

  const pendingFieldList = useMemo(
    () => attendance.filter((r) => (Boolean(r.checkOut) || r.status === "out") && r.approvalStatus === "pending"),
    [attendance],
  )
  const pendingFieldReviews = pendingFieldList.length

  const activeFieldList = useMemo(
    () =>
      attendance.filter(
        (r) =>
          !r.checkOut &&
          r.status !== "out" &&
          (r.dutyMode === "field_work" ||
            r.dutyMode === "emergency_callout" ||
            r.status === "field_work" ||
            r.status === "emergency"),
      ),
    [attendance],
  )
  const activeFieldCount = activeFieldList.length

  const supervisorDecisionsList = useMemo(
    () => attendance.filter((r) => r.approvalStatus === "approved" || r.approvalStatus === "rejected"),
    [attendance],
  )

  const pendingLeavesList = useMemo(() => leaves.filter((l) => l.status === "pending"), [leaves])

  const departmentCoverage = useMemo(() => {
    const todayUserSet = new Set(attendance.filter((r) => r.date === today).map((r) => r.userId))
    const map = new Map<string, { department: string; supervisors: string[]; totalStaff: number; presentToday: number }>()
    for (const u of users) {
      const dept = u.department || "General"
      const entry = map.get(dept) || { department: dept, supervisors: [], totalStaff: 0, presentToday: 0 }
      entry.totalStaff += 1
      if (u.role === "supervisor") entry.supervisors.push(u.name)
      if (todayUserSet.has(u.uid) || todayUserSet.has(u.id)) entry.presentToday += 1
      map.set(dept, entry)
    }
    return Array.from(map.values())
  }, [users, attendance, today])

  const navItems =
    roleView === "employee"
      ? [
          { id: "attendance", label: "Attendance & Integrity", icon: Clock },
          { id: "logins", label: "Login & Activity Audit", icon: Activity },
          { id: "directory", label: "Employee Accounts", icon: Users },
        ]
      : roleView === "hr"
        ? [
            { id: "payroll", label: "Payroll Runs Audit", icon: DollarSign },
            { id: "leaves", label: "Leave Governance", icon: Calendar },
            { id: "logins", label: "HR Activity Trail", icon: Activity },
            { id: "directory", label: "HR Officers", icon: Users },
          ]
        : [
            { id: "field-oversight", label: "Field GPS Oversight", icon: Compass },
            { id: "departments", label: "Department Coverage", icon: MapPin },
            { id: "logins", label: "Supervisor Activity Trail", icon: Activity },
            { id: "directory", label: "Supervisor Accounts", icon: Users },
          ]

  const meta = ROLE_META[roleView]
  const adminName = profile?.name || "Administrator"
  const adminEmail = profile?.email || ""

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r hidden md:flex flex-col">
        <div className="p-6 border-b">
          <div className="flex items-center space-x-3">
            <Avatar className="h-10 w-10 bg-navy text-white">
              <AvatarFallback className="bg-navy text-white">
                {adminName
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="font-semibold text-sm truncate text-navy">{adminName}</p>
              <p className="text-xs text-muted-foreground truncate">{adminEmail}</p>
              <p className="text-[11px] font-medium text-steel-blue mt-0.5">{meta.badge}</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <Button
                key={item.id}
                variant={activeTab === item.id ? "default" : "ghost"}
                className={`w-full justify-start ${
                  activeTab === item.id ? "bg-steel-blue hover:bg-steel-blue/90 text-white" : ""
                }`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon className="mr-2 h-4 w-4" />
                {item.label}
              </Button>
            )
          })}
        </nav>

        <div className="p-4 border-t space-y-2">
          <Button variant="outline" className="w-full justify-start text-navy" onClick={onReturnToAdmin}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Admin
          </Button>
          <Button variant="outline" className="w-full justify-start text-red-600 hover:text-red-700" onClick={handleSignOut}>
            <LogOut className="mr-2 h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-steel-blue">{meta.title}</h1>
              <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                Admin Read-Only Audit
              </span>
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">{meta.subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onReturnToAdmin}>
              <ArrowLeft className="h-3.5 w-3.5 mr-1.5" />
              Admin Home
            </Button>
            <Button variant="outline" size="sm" onClick={() => void loadMonitorData()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <NotificationsPanel />
          </div>
        </header>

        {/* Mobile Nav */}
        <div className="md:hidden flex overflow-x-auto bg-white border-b px-4 py-2 gap-2">
          {navItems.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={activeTab === item.id ? "default" : "outline"}
              className={activeTab === item.id ? "bg-steel-blue text-white shrink-0" : "shrink-0"}
              onClick={() => setActiveTab(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        <main className="flex-1 p-6 space-y-6">
          {/* Role-Specific Interactive Oversight KPI Strip (click any card to pop up its records) */}
          {roleView === "employee" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("accounts")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setActiveCardModal("accounts")
                }}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Employee Accounts</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-navy">{roleUsers.length}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Active role: employee · View list</p>
                </CardContent>
              </Card>
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("clocked_in_today")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setActiveCardModal("clocked_in_today")
                }}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Clocked In Today</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">{todayPresentCount}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Recorded on {today} · View records</p>
                </CardContent>
              </Card>
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("audit_events")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setActiveCardModal("audit_events")
                }}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Login &amp; Shift Events</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-steel-blue">{roleAuditLogs.length}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Recent auditable actions · View log</p>
                </CardContent>
              </Card>
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("flagged_checks")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setActiveCardModal("flagged_checks")
                }}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Flagged Attendance Checks</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className={cn("text-2xl font-bold font-mono tabular-nums", anomalyCount > 0 ? "text-amber-700" : "text-emerald-700")}>
                    {anomalyCount}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">Missing GPS or unlogged breaks · Inspect</p>
                </CardContent>
              </Card>
            </div>
          )}

          {roleView === "hr" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("accounts")}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">HR Officers</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-navy">{roleUsers.length}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Assigned HR accounts · View list</p>
                </CardContent>
              </Card>
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("payroll_batches")}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Payroll Batches</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-steel-blue">{payrolls.length}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Draft &amp; processed runs · View batches</p>
                </CardContent>
              </Card>
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("pending_leaves")}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Pending Leave Queue</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-amber-700">{pendingLeavesList.length}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Awaiting HR / Supervisor · View requests</p>
                </CardContent>
              </Card>
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("audit_events")}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">HR Audit Actions</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-navy">{roleAuditLogs.length}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Recent HR-tracked events · View log</p>
                </CardContent>
              </Card>
            </div>
          )}

          {roleView === "supervisor" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("accounts")}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Active Supervisors</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-navy">{roleUsers.length}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Across {departmentCoverage.length} departments · View</p>
                </CardContent>
              </Card>
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("pending_field")}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Pending Field Reviews</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-amber-700">{pendingFieldReviews}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Awaiting supervisor sign-off · View</p>
                </CardContent>
              </Card>
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("active_field")}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Active in Field Now</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-sky-700">{activeFieldCount}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Live dispatched staff · View</p>
                </CardContent>
              </Card>
              <Card
                role="button"
                tabIndex={0}
                onClick={() => setActiveCardModal("supervisor_decisions")}
                className="border-slate-200 shadow-none cursor-pointer hover:border-steel-blue/60 hover:bg-slate-50/60 transition-colors"
              >
                <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Supervisor Decisions</CardTitle>
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                    {supervisorDecisionsList.length}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">Completed field shift audits · View</p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* TAB: Employee Attendance & Integrity Audit */}
          {activeTab === "attendance" && (
            <Card className="border-slate-200 shadow-none">
              <CardHeader className="border-b border-slate-100 pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base text-navy">Employee Attendance &amp; Cryptographic Audit</CardTitle>
                  <CardDescription className="text-xs">
                    Verify employee clock-ins, automatic 1-hour break deductions, overtime calculations, and Sepolia
                    on-chain hashes
                  </CardDescription>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter employee, site, date..."
                    className="h-8 pl-8 text-xs"
                  />
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="rounded-md border border-slate-200 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Employee</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Check In / Out</TableHead>
                        <TableHead>Net / Break / OT</TableHead>
                        <TableHead>Duty &amp; Site</TableHead>
                        <TableHead>On-Chain Proof</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {employeeAttendance.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8 text-sm text-muted-foreground">
                            No employee attendance records found.
                          </TableCell>
                        </TableRow>
                      ) : (
                        employeeAttendance.slice(0, 50).map((rec) => {
                          const grossSec = rec.checkOut
                            ? Math.max(0, Math.floor((new Date(rec.checkOut).getTime() - new Date(rec.checkIn).getTime()) / 1000))
                            : 0
                          const netSec = Math.max(0, grossSec - (rec.totalBreakTime || 0))
                          const missingGps =
                            (rec.dutyMode === "field_work" || rec.clockOutMethod === "field") &&
                            rec.checkOut &&
                            (typeof rec.checkOutLatitude !== "number" || typeof rec.checkOutLongitude !== "number")

                          return (
                            <TableRow key={rec.id}>
                              <TableCell>
                                <p className="font-medium text-sm text-navy">{rec.userName}</p>
                                <p className="text-xs text-muted-foreground">{rec.department}</p>
                              </TableCell>
                              <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">{rec.date}</TableCell>
                              <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">
                                <div>In: {formatTimeShort(rec.checkIn)}</div>
                                <div className="text-muted-foreground">Out: {formatTimeShort(rec.checkOut)}</div>
                              </TableCell>
                              <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">
                                <div className="font-semibold text-navy">
                                  Net: {rec.checkOut ? formatDurationHm(netSec) : "Active"}
                                </div>
                                <div className="text-muted-foreground">
                                  Brk: {formatDurationHm(rec.totalBreakTime)} · OT: {formatDurationHm(rec.overtime)}
                                </div>
                              </TableCell>
                              <TableCell className="text-xs">
                                <p className="font-medium text-navy capitalize">
                                  {(rec.dutyMode || "office").replace("_", " ")}
                                </p>
                                <p className="text-muted-foreground truncate max-w-[180px]">
                                  {rec.checkOutLocation || rec.location || "Avenor Office"}
                                </p>
                                {missingGps && (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-medium">
                                    <AlertTriangle className="h-3 w-3" />
                                    No out GPS
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-xs whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  {rec.txHash ? (
                                    <a
                                      href={`https://sepolia.etherscan.io/tx/${rec.txHash}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-mono text-emerald-700 hover:underline"
                                    >
                                      <ShieldCheck className="h-3.5 w-3.5" />
                                      Sepolia <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    <span className="text-slate-600">SHA-256</span>
                                  )}
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 px-2 text-[11px] text-steel-blue"
                                    disabled={verifyingId === rec.id}
                                    onClick={() => void handleVerifyRecord(rec.id)}
                                  >
                                    {verifyingId === rec.id ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : verifiedMap[rec.id] ? (
                                      <span className={verifiedMap[rec.id].verified ? "text-emerald-700" : "text-red-600"}>
                                        {verifiedMap[rec.id].verified ? "Verified" : "Mismatch"}
                                      </span>
                                    ) : (
                                      "Verify"
                                    )}
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          )
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* TAB: Supervisor Field GPS Oversight (reuses SupervisorFieldInspector in readOnly oversight mode) */}
          {activeTab === "field-oversight" && <SupervisorFieldInspector readOnly />}

          {/* TAB: Supervisor Department Coverage */}
          {activeTab === "departments" && (
            <Card className="border-slate-200 shadow-none">
              <CardHeader className="border-b border-slate-100 pb-4">
                <CardTitle className="text-base text-navy">Department Supervision &amp; Attendance Coverage</CardTitle>
                <CardDescription className="text-xs">
                  Verify which departments have assigned supervisors and live attendance rates for {today}
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="rounded-md border border-slate-200 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Department</TableHead>
                        <TableHead>Assigned Supervisors</TableHead>
                        <TableHead>Present Today</TableHead>
                        <TableHead>Total Staff</TableHead>
                        <TableHead>Coverage</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {departmentCoverage.map((dept) => {
                        const rate = dept.totalStaff > 0 ? Math.round((dept.presentToday / dept.totalStaff) * 100) : 0
                        return (
                          <TableRow key={dept.department}>
                            <TableCell className="font-medium text-navy">{dept.department}</TableCell>
                            <TableCell className="text-xs">
                              {dept.supervisors.length > 0 ? (
                                dept.supervisors.join(", ")
                              ) : (
                                <span className="text-amber-700 font-medium">No supervisor assigned</span>
                              )}
                            </TableCell>
                            <TableCell className="font-mono tabular-nums">{dept.presentToday}</TableCell>
                            <TableCell className="font-mono tabular-nums">{dept.totalStaff}</TableCell>
                            <TableCell className="font-mono tabular-nums font-semibold text-navy">{rate}%</TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* TAB: HR Payroll Runs Audit */}
          {activeTab === "payroll" && (
            <Card className="border-slate-200 shadow-none">
              <CardHeader className="border-b border-slate-100 pb-4">
                <CardTitle className="text-base text-navy">HR Payroll Batches Audit</CardTitle>
                <CardDescription className="text-xs">
                  Read-only oversight of payroll runs created and processed by HR officers
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="rounded-md border border-slate-200 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Payroll Month</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead>Staff Count</TableHead>
                        <TableHead>Total Amount</TableHead>
                        <TableHead>Prepared By</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {payrolls.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8 text-sm text-muted-foreground">
                            No payroll batches have been generated by HR yet.
                          </TableCell>
                        </TableRow>
                      ) : (
                        payrolls.map((p) => (
                          <TableRow key={p.id}>
                            <TableCell className="font-mono tabular-nums font-medium text-navy">{p.month}</TableCell>
                            <TableCell>{p.department}</TableCell>
                            <TableCell className="font-mono tabular-nums">{p.employeeCount}</TableCell>
                            <TableCell className="font-mono tabular-nums font-semibold text-navy">
                              GHS {Number(p.totalAmount || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-xs">{p.createdBy}</TableCell>
                            <TableCell>
                              <span
                                className={cn(
                                  "text-xs font-semibold capitalize",
                                  p.status === "processed"
                                    ? "text-emerald-700"
                                    : p.status === "finalized"
                                      ? "text-steel-blue"
                                      : "text-amber-700",
                                )}
                              >
                                {p.status}
                              </span>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* TAB: HR Leave Governance */}
          {activeTab === "leaves" && (
            <Card className="border-slate-200 shadow-none">
              <CardHeader className="border-b border-slate-100 pb-4">
                <CardTitle className="text-base text-navy">Leave Governance Overview</CardTitle>
                <CardDescription className="text-xs">
                  Monitor leave approvals and pending queue across departments (processed by HR and Supervisors)
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="rounded-md border border-slate-200 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Staff Member</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead>Leave Type</TableHead>
                        <TableHead>Period</TableHead>
                        <TableHead>Days</TableHead>
                        <TableHead>Status &amp; Reviewer</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {leaves.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8 text-sm text-muted-foreground">
                            No leave applications recorded.
                          </TableCell>
                        </TableRow>
                      ) : (
                        leaves.map((l) => (
                          <TableRow key={l.id}>
                            <TableCell className="font-medium text-navy">{l.userName}</TableCell>
                            <TableCell className="text-xs">{l.department}</TableCell>
                            <TableCell className="text-xs">{l.leaveType}</TableCell>
                            <TableCell className="font-mono tabular-nums text-xs">
                              {l.startDate} → {l.endDate}
                            </TableCell>
                            <TableCell className="font-mono tabular-nums text-xs">{l.days}</TableCell>
                            <TableCell className="text-xs">
                              <span
                                className={cn(
                                  "font-semibold capitalize",
                                  l.status === "approved"
                                    ? "text-emerald-700"
                                    : l.status === "rejected"
                                      ? "text-red-700"
                                      : "text-amber-700",
                                )}
                              >
                                {l.status}
                              </span>
                              {l.reviewedBy && <span className="text-muted-foreground"> · {l.reviewedBy}</span>}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* TAB: Login & Activity Audit Trail */}
          {activeTab === "logins" && (
            <Card className="border-slate-200 shadow-none">
              <CardHeader className="border-b border-slate-100 pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base text-navy">Login &amp; Operational Audit Trail</CardTitle>
                  <CardDescription className="text-xs">
                    Verify authentication sessions, attendance events, and role actions recorded in Firestore
                  </CardDescription>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search user, event..."
                    className="h-8 pl-8 text-xs"
                  />
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="rounded-md border border-slate-200 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Timestamp</TableHead>
                        <TableHead>Event</TableHead>
                        <TableHead>User</TableHead>
                        <TableHead>Role</TableHead>
                        <TableHead>Description</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {roleAuditLogs.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center py-8 text-sm text-muted-foreground">
                            No matching audit events recorded yet.
                          </TableCell>
                        </TableRow>
                      ) : (
                        roleAuditLogs.map((log) => (
                          <TableRow key={log.id}>
                            <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-xs font-semibold text-navy whitespace-nowrap">
                              {log.eventType}
                            </TableCell>
                            <TableCell className="text-xs">
                              <p className="font-medium text-navy">{log.userName}</p>
                              <p className="text-muted-foreground">{log.userEmail}</p>
                            </TableCell>
                            <TableCell className="text-xs capitalize">{log.userRole}</TableCell>
                            <TableCell className="text-xs text-slate-700">{log.description}</TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* TAB: Role Accounts Directory */}
          {activeTab === "directory" && (
            <Card className="border-slate-200 shadow-none">
              <CardHeader className="border-b border-slate-100 pb-4">
                <CardTitle className="text-base text-navy capitalize">{roleView} Accounts Directory</CardTitle>
                <CardDescription className="text-xs">
                  Inspect registered {roleView} accounts and drill into full individual attendance records
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="rounded-md border border-slate-200 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Inspect</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {roleUsers.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center py-8 text-sm text-muted-foreground">
                            No accounts are currently assigned the &quot;{roleView}&quot; role.
                          </TableCell>
                        </TableRow>
                      ) : (
                        roleUsers.map((u) => (
                          <TableRow key={u.id}>
                            <TableCell className="font-medium text-navy">{u.name}</TableCell>
                            <TableCell className="text-xs">{u.email}</TableCell>
                            <TableCell className="text-xs">{u.department}</TableCell>
                            <TableCell className="text-xs">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 font-medium",
                                  u.status === "Active" ? "text-emerald-700" : "text-slate-500",
                                )}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {u.status}
                              </span>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button variant="outline" size="sm" onClick={() => handleViewUser(u)}>
                                <Eye className="h-3.5 w-3.5 mr-1.5" />
                                View Record
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}
        </main>
      </div>

      {/* Interactive KPI Card Record Pop-Up Dialog */}
      <Dialog open={activeCardModal !== null} onOpenChange={(open) => !open && setActiveCardModal(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="text-navy">
              {activeCardModal === "accounts"
                ? `${roleView === "hr" ? "HR" : roleView === "supervisor" ? "Supervisor" : "Employee"} Accounts`
                : activeCardModal === "clocked_in_today"
                  ? `Clocked In Today (${today})`
                  : activeCardModal === "audit_events"
                    ? `${roleView === "hr" ? "HR" : roleView === "supervisor" ? "Supervisor" : "Login & Shift"} Audit Events`
                    : activeCardModal === "flagged_checks"
                      ? "Flagged Attendance Checks"
                      : activeCardModal === "payroll_batches"
                        ? "Payroll Batches"
                        : activeCardModal === "pending_leaves"
                          ? "Pending Leave Requests"
                          : activeCardModal === "pending_field"
                            ? "Pending End-of-Day Field Reviews"
                            : activeCardModal === "active_field"
                              ? "Staff Currently Active in Field"
                              : "Supervisor Field Shift Decisions"}
            </DialogTitle>
            <DialogDescription>
              {activeCardModal === "flagged_checks"
                ? "Completed shifts flagged for missing end-of-day field GPS, unlogged breaks across the break window, or extended hours."
                : activeCardModal === "clocked_in_today"
                  ? "Live check-in and shift records recorded today."
                  : activeCardModal === "audit_events"
                    ? "Latest login, logout, attendance, and operational audit trail entries."
                    : "Live records fetched from Firestore."}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[65vh] overflow-y-auto rounded-md border border-slate-200">
            {activeCardModal === "accounts" && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roleUsers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-sm text-muted-foreground">
                        No accounts registered for this role.
                      </TableCell>
                    </TableRow>
                  ) : (
                    roleUsers.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="font-medium text-navy">{u.name}</TableCell>
                        <TableCell className="text-xs">{u.email}</TableCell>
                        <TableCell className="text-xs">{u.department}</TableCell>
                        <TableCell className="text-xs">{u.status}</TableCell>
                        <TableCell className="text-right">
                          <Button variant="outline" size="sm" onClick={() => handleViewUser(u)}>
                            <Eye className="h-3.5 w-3.5 mr-1.5" />
                            Inspect
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}

            {activeCardModal === "clocked_in_today" && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Duty &amp; Location</TableHead>
                    <TableHead>Check In</TableHead>
                    <TableHead>Check Out</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {todayAttendanceRecords.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-sm text-muted-foreground">
                        No employees have clocked in yet on {today}.
                      </TableCell>
                    </TableRow>
                  ) : (
                    todayAttendanceRecords.map((rec) => (
                      <TableRow key={rec.id}>
                        <TableCell className="font-medium text-navy">{rec.userName}</TableCell>
                        <TableCell className="text-xs">{rec.department}</TableCell>
                        <TableCell className="text-xs">
                          <span className="capitalize font-medium">{(rec.dutyMode || "office").replace("_", " ")}</span>
                          <span className="text-muted-foreground"> · {rec.checkOutLocation || rec.location || "Avenor Office"}</span>
                        </TableCell>
                        <TableCell className="font-mono tabular-nums text-xs">{formatTimeShort(rec.checkIn)}</TableCell>
                        <TableCell className="font-mono tabular-nums text-xs">{formatTimeShort(rec.checkOut)}</TableCell>
                        <TableCell className="text-xs capitalize">{rec.checkOut ? "Completed" : rec.status}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}

            {activeCardModal === "audit_events" && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Event</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Description</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roleAuditLogs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-sm text-muted-foreground">
                        No audit events recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    roleAuditLogs.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-navy whitespace-nowrap">
                          {log.eventType}
                        </TableCell>
                        <TableCell className="text-xs">
                          <p className="font-medium text-navy">{log.userName}</p>
                          <p className="text-muted-foreground">{log.userEmail}</p>
                        </TableCell>
                        <TableCell className="text-xs capitalize">{log.userRole}</TableCell>
                        <TableCell className="text-xs text-slate-700">{log.description}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}

            {activeCardModal === "flagged_checks" && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Check In / Out</TableHead>
                    <TableHead>Break / OT</TableHead>
                    <TableHead>Flagged Reason(s)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {flaggedRecords.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-sm text-muted-foreground">
                        No flagged attendance anomalies found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    flaggedRecords.map(({ record, reasons }) => (
                      <TableRow key={record.id}>
                        <TableCell>
                          <p className="font-medium text-navy text-xs">{record.userName}</p>
                          <p className="text-[11px] text-muted-foreground">{record.department}</p>
                        </TableCell>
                        <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">{record.date}</TableCell>
                        <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">
                          {formatTimeShort(record.checkIn)} → {formatTimeShort(record.checkOut)}
                        </TableCell>
                        <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">
                          Brk: {formatDurationHm(record.totalBreakTime)} · OT: {formatDurationHm(record.overtime)}
                        </TableCell>
                        <TableCell className="text-xs">
                          <ul className="space-y-1">
                            {reasons.map((reason) => (
                              <li key={reason} className="inline-flex items-center gap-1.5 text-amber-800 font-medium block">
                                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 inline" />
                                <span>{reason}</span>
                              </li>
                            ))}
                          </ul>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}

            {activeCardModal === "payroll_batches" && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Staff</TableHead>
                    <TableHead>Total Amount</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payrolls.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-sm text-muted-foreground">
                        No payroll batches recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    payrolls.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-mono tabular-nums font-medium text-navy">{p.month}</TableCell>
                        <TableCell className="text-xs">{p.department}</TableCell>
                        <TableCell className="font-mono tabular-nums text-xs">{p.employeeCount}</TableCell>
                        <TableCell className="font-mono tabular-nums text-xs font-semibold">
                          GHS {Number(p.totalAmount || 0).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs capitalize font-medium">{p.status}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}

            {activeCardModal === "pending_leaves" && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead>Days</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pendingLeavesList.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-sm text-muted-foreground">
                        No pending leave requests.
                      </TableCell>
                    </TableRow>
                  ) : (
                    pendingLeavesList.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="font-medium text-navy text-xs">{l.userName}</TableCell>
                        <TableCell className="text-xs">{l.department}</TableCell>
                        <TableCell className="text-xs">{l.leaveType}</TableCell>
                        <TableCell className="font-mono tabular-nums text-xs">
                          {l.startDate} → {l.endDate}
                        </TableCell>
                        <TableCell className="font-mono tabular-nums text-xs">{l.days}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}

            {(activeCardModal === "pending_field" ||
              activeCardModal === "active_field" ||
              activeCardModal === "supervisor_decisions") && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Staff Member</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Timeframe</TableHead>
                    <TableHead>Site &amp; End GPS</TableHead>
                    <TableHead>Status / Reviewer</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(() => {
                    const list =
                      activeCardModal === "pending_field"
                        ? pendingFieldList
                        : activeCardModal === "active_field"
                          ? activeFieldList
                          : supervisorDecisionsList
                    if (list.length === 0) {
                      return (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center py-8 text-sm text-muted-foreground">
                            No matching field shift records.
                          </TableCell>
                        </TableRow>
                      )
                    }
                    return list.map((rec) => (
                      <TableRow key={rec.id}>
                        <TableCell>
                          <p className="font-medium text-navy text-xs">{rec.userName}</p>
                          <p className="text-[11px] text-muted-foreground">{rec.department}</p>
                        </TableCell>
                        <TableCell className="font-mono tabular-nums text-xs">{rec.date}</TableCell>
                        <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">
                          {formatTimeShort(rec.checkIn)} → {rec.checkOut ? formatTimeShort(rec.checkOut) : "Active"}
                        </TableCell>
                        <TableCell className="text-xs">
                          <p className="font-medium text-navy">{rec.checkOutLocation || rec.location || "Field Site"}</p>
                          {typeof rec.checkOutLatitude === "number" && typeof rec.checkOutLongitude === "number" && (
                            <p className="font-mono tabular-nums text-[11px] text-sky-700">
                              {rec.checkOutLatitude.toFixed(5)}, {rec.checkOutLongitude.toFixed(5)}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="capitalize font-semibold">{rec.approvalStatus || rec.status}</span>
                          {rec.approvedBy && <span className="text-muted-foreground"> · {rec.approvedBy}</span>}
                        </TableCell>
                      </TableRow>
                    ))
                  })()}
                </TableBody>
              </Table>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
