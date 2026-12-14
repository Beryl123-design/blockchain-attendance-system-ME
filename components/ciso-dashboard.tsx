"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Eye,
  Activity,
  FileWarning,
  Megaphone,
  Calendar,
  History,
  UserIcon,
  LogOut,
  RefreshCw,
  Download,
  Search,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Loader2,
  Lock,
  Building2,
  CalendarRange,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/use-toast"
import { BlockchainLedgerCard } from "@/components/blockchain-ledger-card"
import { IssuesList } from "@/components/issues-list"
import { ReportIssueForm } from "@/components/report-issue-form"
import { ManageBulletins } from "@/components/manage-bulletins"
import { AuditExceptionsPanel } from "@/components/audit-exceptions-panel"
import { ShiftRosterPanel } from "@/components/office-operations-panel"
import { LeaveForm } from "@/components/leave-form"
import { TimeTracking } from "@/components/time-tracking"
import { AttendanceHistory } from "@/components/attendance-history"
import { UserProfile } from "@/components/user-profile"
import { NotificationsPanel } from "@/components/notifications-panel"
import { useAuth } from "@/components/auth-provider"
import {
  getUsers,
  getAttendanceRecords,
  getIssues,
  getAuditLogs,
  getAuditExceptions,
  getLeaveApplications,
  verifyAttendanceRecord,
  createAuditLog,
  type AppUser,
  type AttendanceRecord,
  type IssueRecord,
  type AuditLogRecord,
  type AuditExceptionRecord,
  type LeaveApplication,
} from "@/lib/api-client"
import { getReportingSuperiorLabel } from "@/lib/departments"

const SENSITIVE_EVENT_KEYWORDS = [
  "user management",
  "settings",
  "seed",
  "escalat",
  "security",
  "audit",
  "payroll",
  "blockchain",
  "bulletin",
]

function isPrivilegedAuditEvent(log: AuditLogRecord): boolean {
  const role = (log.userRole || "").toLowerCase()
  if (role === "admin" || role === "hr" || role === "ciso" || role === "md" || role === "director") {
    return true
  }
  const ev = (log.eventType || "").toLowerCase()
  return SENSITIVE_EVENT_KEYWORDS.some((kw) => ev.includes(kw))
}

interface AttendanceAnomaly {
  record: AttendanceRecord
  reason: string
  severity: "high" | "medium"
}

export function CISODashboard() {
  const { profile, signOutUser } = useAuth()
  const [activeTab, setActiveTab] = useState("overview")
  const [users, setUsers] = useState<AppUser[]>([])
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([])
  const [issues, setIssues] = useState<IssueRecord[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([])
  const [auditExceptions, setAuditExceptions] = useState<AuditExceptionRecord[]>([])
  const [myLeaves, setMyLeaves] = useState<LeaveApplication[]>([])
  const [isRefreshing, setIsRefreshing] = useState(false)

  // Privileged watchtower filters
  const [auditSearch, setAuditSearch] = useState("")
  const [auditRoleFilter, setAuditRoleFilter] = useState("all")

  // Hash verification state
  const [verifyingId, setVerifyingId] = useState<string | null>(null)
  const [verifiedMap, setVerifiedMap] = useState<Record<string, { verified: boolean; anchoredOnChain: boolean }>>({})

  const userName = profile?.name || "Chief Information Security Officer"
  const userEmail = profile?.email || ""
  const reportingLine = getReportingSuperiorLabel(profile?.role || "ciso", profile?.department)

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsRefreshing(true)
    try {
      const [usersData, attRes, issuesRes, logsData, exceptionsData, myLeavesRes] = await Promise.all([
        getUsers(profile).catch(() => [] as AppUser[]),
        getAttendanceRecords({ allUsers: true }).catch(() => ({ records: [] as AttendanceRecord[] })),
        getIssues({ allUsers: true }).catch(() => ({ issues: [] as IssueRecord[] })),
        getAuditLogs({ allUsers: true, max: 120 }).catch(() => [] as AuditLogRecord[]),
        getAuditExceptions().catch(() => [] as AuditExceptionRecord[]),
        getLeaveApplications({ userId: profile.uid }).catch(() => ({ applications: [] as LeaveApplication[] })),
      ])

      setUsers(usersData)
      setAttendanceRecords(attRes.records)
      setIssues(issuesRes.issues)
      setAuditLogs(logsData)
      setAuditExceptions(exceptionsData)
      setMyLeaves(myLeavesRes.applications)
    } catch (error) {
      console.error("Failed to load CISO command center data:", error)
      toast({
        title: "Security Telemetry Sync Error",
        description: "Could not load live security metrics. Please try refreshing.",
        variant: "destructive",
      })
    } finally {
      setIsRefreshing(false)
    }
  }, [profile])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleSignOut = async () => {
    if (profile) {
      await createAuditLog({
        eventType: "Logout",
        description: `${profile.name} signed out of the CISO Security Command portal`,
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

  const securityIncidents = useMemo(
    () => issues.filter((i) => i.routingTarget === "ciso"),
    [issues],
  )
  const activeSecurityIncidentsCount = useMemo(
    () => securityIncidents.filter((i) => i.status !== "solved" && i.status !== "closed").length,
    [securityIncidents],
  )

  const privilegedLogs = useMemo(
    () => auditLogs.filter(isPrivilegedAuditEvent),
    [auditLogs],
  )
  const adminActionCount = useMemo(
    () => auditLogs.filter((l) => (l.userRole || "").toLowerCase() === "admin").length,
    [auditLogs],
  )

  const filteredPrivilegedLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase()
    return privilegedLogs.filter((log) => {
      if (auditRoleFilter !== "all" && (log.userRole || "").toLowerCase() !== auditRoleFilter) {
        return false
      }
      if (!q) return true
      return (
        (log.eventType || "").toLowerCase().includes(q) ||
        (log.description || "").toLowerCase().includes(q) ||
        (log.userName || "").toLowerCase().includes(q) ||
        (log.userEmail || "").toLowerCase().includes(q)
      )
    })
  }, [privilegedLogs, auditRoleFilter, auditSearch])

  const hashedRecordsCount = useMemo(
    () => attendanceRecords.filter((r) => Boolean(r.blockchainHash)).length,
    [attendanceRecords],
  )
  const anchoredRecordsCount = useMemo(
    () => attendanceRecords.filter((r) => Boolean(r.txHash)).length,
    [attendanceRecords],
  )
  const hashCoveragePct =
    attendanceRecords.length > 0 ? Math.round((hashedRecordsCount / attendanceRecords.length) * 100) : 100

  const openExceptionsCount = useMemo(
    () => auditExceptions.filter((e) => e.status !== "closed").length,
    [auditExceptions],
  )

  // Detect attendance integrity / GPS anomalies for security review
  const anomalies = useMemo<AttendanceAnomaly[]>(() => {
    const list: AttendanceAnomaly[] = []
    for (const rec of attendanceRecords) {
      if (!rec.blockchainHash) {
        list.push({
          record: rec,
          reason: "Missing SHA-256 cryptographic integrity hash",
          severity: "high",
        })
        continue
      }
      const isField = rec.dutyMode === "field_work" || rec.dutyMode === "emergency_callout"
      if (isField && (typeof rec.latitude !== "number" || typeof rec.longitude !== "number")) {
        list.push({
          record: rec,
          reason: "Field / Emergency shift recorded without GPS coordinates",
          severity: "high",
        })
        continue
      }
      if (rec.checkIn && rec.checkOut) {
        const durationSec = (new Date(rec.checkOut).getTime() - new Date(rec.checkIn).getTime()) / 1000
        if (Number.isFinite(durationSec) && durationSec > 14 * 3600) {
          list.push({
            record: rec,
            reason: `Unusually long shift duration (${Math.round((durationSec / 3600) * 10) / 10} hrs)`,
            severity: "medium",
          })
        }
      }
    }
    return list.slice(0, 20)
  }, [attendanceRecords])

  const systemAdmins = useMemo(
    () => users.filter((u) => u.role === "admin"),
    [users],
  )

  const handleVerifyRecord = async (recordId: string) => {
    setVerifyingId(recordId)
    try {
      const res = await verifyAttendanceRecord(recordId)
      setVerifiedMap((prev) => ({
        ...prev,
        [recordId]: { verified: res.verified, anchoredOnChain: Boolean(res.anchoredOnChain) },
      }))
      await createAuditLog({
        eventType: "Blockchain Verification",
        description: `CISO verified attendance record ${recordId}: ${res.anchoredOnChain ? "Ethereum Sepolia anchored" : res.verified ? "SHA-256 intact" : "MISMATCH DETECTED"}`,
        userRole: profile?.role || "ciso",
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})
      toast({
        title: res.anchoredOnChain
          ? "Verified on Ethereum Sepolia"
          : res.verified
            ? "SHA-256 Integrity Verified"
            : "Cryptographic Mismatch Alert",
        description: res.anchoredOnChain
          ? "Record hash matches the immutable Sepolia AttendanceRegistry contract."
          : res.verified
            ? "Stored payload matches its SHA-256 cryptographic digest."
            : "The attendance payload did not match its stored hash!",
        variant: res.verified ? "default" : "destructive",
      })
    } catch (error) {
      toast({
        title: "Verification Failed",
        description: error instanceof Error ? error.message : "Could not verify record integrity.",
        variant: "destructive",
      })
    } finally {
      setVerifyingId(null)
    }
  }

  const handleExportPrivilegedCsv = () => {
    const headers = ["Timestamp", "Actor", "Role", "Email", "Event Type", "Description"]
    const rows = filteredPrivilegedLogs.map((l) => [
      l.createdAt ? new Date(l.createdAt).toISOString() : "",
      l.userName || "",
      l.userRole || "",
      l.userEmail || "",
      l.eventType || "",
      l.description || "",
    ])
    const csv = [headers, ...rows]
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `ecg-ciso-privileged-audit-${new Date().toISOString().split("T")[0]}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const navItems = [
    { id: "overview", label: "Security Command", icon: Shield },
    {
      id: "security-incidents",
      label: activeSecurityIncidentsCount > 0 ? `Security Incidents (${activeSecurityIncidentsCount})` : "Security Incidents",
      icon: ShieldAlert,
    },
    { id: "privileged-audit", label: "Admin Watchtower", icon: Eye },
    { id: "integrity", label: "Blockchain & Anomalies", icon: ShieldCheck },
    { id: "bulletins", label: "Security Bulletins", icon: Megaphone },
    {
      id: "exceptions",
      label: openExceptionsCount > 0 ? `Compliance Findings (${openExceptionsCount})` : "Compliance Findings",
      icon: FileWarning,
    },
    { id: "roster", label: "Shift Roster", icon: CalendarRange },
    { id: "my-leave", label: "My Leave", icon: Calendar },
    { id: "my-attendance", label: "My Attendance", icon: History },
    { id: "profile", label: "Profile", icon: UserIcon },
  ]

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Sidebar */}
      <aside className="w-64 bg-slate-950 text-slate-100 border-r border-slate-800 hidden md:flex flex-col">
        <div className="p-6 border-b border-slate-800">
          <div className="flex items-center space-x-3">
            <Avatar className="h-10 w-10 bg-emerald-600 text-white">
              <AvatarFallback className="bg-emerald-600 text-white font-semibold">
                {userName
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="font-semibold text-sm text-white truncate">{userName}</p>
              <p className="text-xs text-slate-400 truncate">{userEmail}</p>
              <Badge className="mt-1 text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/20">
                CISO · InfoSec
              </Badge>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-slate-400 leading-snug">
            <Lock className="inline h-3 w-3 mr-1 text-emerald-400" />
            Reports to: {reportingLine}
          </p>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <Button
                key={item.id}
                variant="ghost"
                className={`w-full justify-start ${
                  active
                    ? "bg-emerald-600 text-white hover:bg-emerald-600/90 hover:text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon className="mr-2 h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Button>
            )
          })}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <Button
            variant="outline"
            className="w-full justify-start border-slate-700 bg-transparent text-red-400 hover:bg-red-950/40 hover:text-red-300"
            onClick={handleSignOut}
          >
            <LogOut className="mr-2 h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b px-6 py-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-navy truncate">
                {navItems.find((i) => i.id === activeTab)?.label || "CISO Security Command"}
              </h1>
              <Badge variant="outline" className="hidden sm:inline-flex border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px]">
                Independent Security Oversight
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Information Security Governance · Privileged Admin Auditing · Blockchain Integrity Verification
            </p>
          </div>
          <div className="flex items-center space-x-3 shrink-0">
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={isRefreshing}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <NotificationsPanel
              onNavigate={() => setActiveTab("security-incidents")}
            />
            <Button variant="ghost" size="sm" className="md:hidden text-red-600" onClick={handleSignOut}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Mobile navigation */}
        <div className="md:hidden flex overflow-x-auto bg-white border-b px-4 py-2 gap-2">
          {navItems.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={activeTab === item.id ? "default" : "outline"}
              className={activeTab === item.id ? "bg-emerald-600 text-white shrink-0" : "shrink-0"}
              onClick={() => setActiveTab(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        <main className="flex-1 p-6 space-y-6">
          {activeTab === "overview" && (
            <>
              {/* Separation of Duties Governance Callout */}
              <Card className="border-emerald-200 bg-gradient-to-r from-slate-900 to-slate-800 text-white">
                <CardContent className="pt-5 pb-5">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5 text-emerald-400" />
                        <span className="font-semibold text-base">
                          Separation of Duties: CISO Office vs. System Administration (IT)
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
                        The <strong>System Administrator</strong> operates platform configuration and accounts under the{" "}
                        <strong>Director of Corporate Services &amp; Technology</strong>. As{" "}
                        <strong>Chief Information Security Officer (CISO)</strong>, you report independently to the{" "}
                        <strong>Managing Director</strong>—auditing privileged Admin/HR actions, verifying cryptographic
                        attendance hashes, managing security bulletins, and issuing compliance findings against any unit
                        including IT.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Button
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700 text-white"
                        onClick={() => setActiveTab("privileged-audit")}
                      >
                        <Eye className="mr-1.5 h-3.5 w-3.5" />
                        Inspect Admin Activity
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-slate-600 bg-transparent text-slate-100 hover:bg-slate-700"
                        onClick={() => setActiveTab("exceptions")}
                      >
                        <FileWarning className="mr-1.5 h-3.5 w-3.5" />
                        Issue Security Finding
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* 4 Security KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card
                  className="cursor-pointer hover:border-red-300 transition-colors"
                  onClick={() => setActiveTab("security-incidents")}
                >
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Active Security Incidents</CardTitle>
                    <ShieldAlert className="h-4 w-4 text-red-600" />
                  </CardHeader>
                  <CardContent>
                    <div className={`text-2xl font-bold ${activeSecurityIncidentsCount > 0 ? "text-red-600" : "text-navy"}`}>
                      {activeSecurityIncidentsCount}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {securityIncidents.length} total CISO security report{securityIncidents.length === 1 ? "" : "s"}
                    </p>
                  </CardContent>
                </Card>

                <Card
                  className="cursor-pointer hover:border-steel-blue transition-colors"
                  onClick={() => setActiveTab("privileged-audit")}
                >
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Privileged Admin Events</CardTitle>
                    <Eye className="h-4 w-4 text-steel-blue" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-navy">{adminActionCount}</div>
                    <p className="text-xs text-muted-foreground">
                      {privilegedLogs.length} total privileged events · {systemAdmins.length} System Admin{systemAdmins.length === 1 ? "" : "s"} monitored
                    </p>
                  </CardContent>
                </Card>

                <Card
                  className="cursor-pointer hover:border-emerald-300 transition-colors"
                  onClick={() => setActiveTab("integrity")}
                >
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Hash &amp; Ledger Integrity</CardTitle>
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-emerald-700">{hashCoveragePct}%</div>
                    <p className="text-xs text-muted-foreground">
                      {anchoredRecordsCount} Sepolia anchored · {anomalies.length} anomal{anomalies.length === 1 ? "y" : "ies"} flagged
                    </p>
                  </CardContent>
                </Card>

                <Card
                  className="cursor-pointer hover:border-amber-300 transition-colors"
                  onClick={() => setActiveTab("exceptions")}
                >
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Open Compliance Findings</CardTitle>
                    <FileWarning className="h-4 w-4 text-amber-600" />
                  </CardHeader>
                  <CardContent>
                    <div className={`text-2xl font-bold ${openExceptionsCount > 0 ? "text-amber-600" : "text-navy"}`}>
                      {openExceptionsCount}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {auditExceptions.length} total compliance exception{auditExceptions.length === 1 ? "" : "s"}
                    </p>
                  </CardContent>
                </Card>
              </div>

              <BlockchainLedgerCard />

              {/* Two-column watchtower + monitored admins */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="lg:col-span-2">
                  <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-base text-navy flex items-center gap-2">
                        <Activity className="h-4 w-4 text-emerald-600" />
                        Recent Privileged Activity (Admin, HR &amp; Executive)
                      </CardTitle>
                      <CardDescription>Immutable audit log monitored independently by the CISO</CardDescription>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => setActiveTab("privileged-audit")}>
                      Full Watchtower
                    </Button>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                      {privilegedLogs.slice(0, 10).map((log) => (
                        <div key={log.id} className="rounded-md border p-3 bg-white">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Badge
                                variant="outline"
                                className={
                                  (log.userRole || "").toLowerCase() === "admin"
                                    ? "border-amber-300 bg-amber-50 text-amber-900 text-[11px]"
                                    : "border-slate-200 bg-slate-50 text-slate-700 text-[11px]"
                                }
                              >
                                {(log.userRole || "system").toUpperCase()}
                              </Badge>
                              <Badge variant="secondary" className="text-[11px]">
                                {log.eventType}
                              </Badge>
                            </div>
                            <span className="text-[11px] text-muted-foreground">
                              {new Date(log.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-sm text-navy mt-1.5">{log.description}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Actor: {log.userName || "System"} ({log.userEmail || "n/a"})
                          </p>
                        </div>
                      ))}
                      {privilegedLogs.length === 0 && (
                        <p className="text-sm text-muted-foreground text-center py-8">
                          No privileged audit events recorded yet.
                        </p>
                      )}
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base text-navy flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-steel-blue" />
                      Monitored System Administrators
                    </CardTitle>
                    <CardDescription>Privileged IT operators under CISO security oversight</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {systemAdmins.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No System Administrator accounts detected.</p>
                    ) : (
                      systemAdmins.map((admin) => (
                        <div key={admin.id} className="rounded-md border p-3 bg-slate-50/70 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-sm text-navy truncate">{admin.name}</p>
                            <Badge variant="outline" className="text-[10px] border-blue-200 bg-blue-50 text-steel-blue">
                              System Admin
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground truncate">{admin.email}</p>
                          <p className="text-[11px] text-slate-600">
                            Unit: {admin.department} · Operational Head: Director of Corporate Services &amp; Technology
                          </p>
                        </div>
                      ))
                    )}

                    <div className="rounded-md border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-950 space-y-1">
                      <p className="font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                        Attendance Anomalies ({anomalies.length})
                      </p>
                      <p className="text-amber-900/90">
                        {anomalies.length === 0
                          ? "All checked shifts carry valid SHA-256 hashes and required field GPS metadata."
                          : `${anomalies.length} attendance record(s) flagged for missing GPS, missing hash, or extended duration.`}
                      </p>
                      {anomalies.length > 0 && (
                        <Button
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs text-amber-900 underline"
                          onClick={() => setActiveTab("integrity")}
                        >
                          Review flagged shifts →
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            </>
          )}

          {activeTab === "security-incidents" && (
            <IssuesList
              mode="ciso"
              headerAction={<ReportIssueForm onSubmitted={loadData} />}
              onChanged={loadData}
            />
          )}

          {activeTab === "privileged-audit" && (
            <Card>
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-navy">Privileged Activity Watchtower</CardTitle>
                  <CardDescription>
                    Independent audit trail of System Administrator, HR, Director, and security-sensitive operations
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={handleExportPrivilegedCsv} disabled={filteredPrivilegedLogs.length === 0}>
                  <Download className="h-4 w-4 mr-1.5" />
                  Export Audit CSV
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search by actor, event type, or description..."
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                  <Select value={auditRoleFilter} onValueChange={setAuditRoleFilter}>
                    <SelectTrigger className="w-full sm:w-[200px]">
                      <SelectValue placeholder="Filter by role" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Privileged Roles</SelectItem>
                      <SelectItem value="admin">System Admin Only</SelectItem>
                      <SelectItem value="hr">HR Only</SelectItem>
                      <SelectItem value="director">Directorate Heads</SelectItem>
                      <SelectItem value="md">Managing Director</SelectItem>
                      <SelectItem value="ciso">CISO</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Timestamp</TableHead>
                        <TableHead>Actor</TableHead>
                        <TableHead>Role</TableHead>
                        <TableHead>Event Type</TableHead>
                        <TableHead>Action Description</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredPrivilegedLogs.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                            No privileged audit logs match your filter.
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredPrivilegedLogs.map((log) => (
                          <TableRow key={log.id}>
                            <TableCell className="text-xs whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString()}
                            </TableCell>
                            <TableCell>
                              <div className="font-medium text-sm">{log.userName || "System"}</div>
                              <div className="text-xs text-muted-foreground">{log.userEmail || ""}</div>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={
                                  (log.userRole || "").toLowerCase() === "admin"
                                    ? "border-amber-300 bg-amber-50 text-amber-900 text-xs uppercase"
                                    : "text-xs uppercase"
                                }
                              >
                                {log.userRole || "system"}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge variant="secondary" className="text-xs">
                                {log.eventType}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-sm max-w-md">{log.description}</TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {activeTab === "integrity" && (
            <div className="space-y-6">
              <BlockchainLedgerCard />

              {/* Anomaly Scanner */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-navy flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 text-amber-600" />
                    Attendance Integrity &amp; GPS Anomaly Scanner
                  </CardTitle>
                  <CardDescription>
                    Automatically flags shifts lacking cryptographic hashes, field shifts missing GPS coordinates, or extreme durations
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {anomalies.length === 0 ? (
                    <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md p-4">
                      <CheckCircle2 className="h-5 w-5 shrink-0" />
                      <span>No attendance integrity or GPS anomalies detected across {attendanceRecords.length} records.</span>
                    </div>
                  ) : (
                    <div className="rounded-md border overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Employee</TableHead>
                            <TableHead>Department</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead>Flagged Reason</TableHead>
                            <TableHead>Severity</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {anomalies.map(({ record, reason, severity }) => (
                            <TableRow key={`anom-${record.id}`}>
                              <TableCell className="font-medium">{record.userName}</TableCell>
                              <TableCell>{record.department}</TableCell>
                              <TableCell>{record.date}</TableCell>
                              <TableCell className="text-sm">{reason}</TableCell>
                              <TableCell>
                                <Badge className={severity === "high" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}>
                                  {severity.toUpperCase()}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Cryptographic Verification Table */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-navy">Live SHA-256 &amp; Ethereum Sepolia Hash Verification</CardTitle>
                  <CardDescription>Independently re-compute and verify attendance records on demand</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="rounded-md border overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Employee</TableHead>
                          <TableHead>Department</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>SHA-256 Digest</TableHead>
                          <TableHead>Chain Anchor</TableHead>
                          <TableHead className="text-right">Verify</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {attendanceRecords.slice(0, 25).map((rec) => {
                          const vState = verifiedMap[rec.id]
                          return (
                            <TableRow key={rec.id}>
                              <TableCell className="font-medium">{rec.userName}</TableCell>
                              <TableCell>{rec.department}</TableCell>
                              <TableCell>{rec.date}</TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {rec.blockchainHash ? `${rec.blockchainHash.slice(0, 14)}…` : "Missing"}
                              </TableCell>
                              <TableCell>
                                {rec.txHash ? (
                                  <a
                                    href={`https://sepolia.etherscan.io/tx/${rec.txHash}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                                  >
                                    Sepolia Tx
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <Badge variant="outline" className="text-xs">SHA-256 Only</Badge>
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                {vState ? (
                                  <Badge
                                    className={
                                      vState.verified
                                        ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100"
                                        : "bg-red-100 text-red-800 hover:bg-red-100"
                                    }
                                  >
                                    {vState.anchoredOnChain
                                      ? "On-Chain Verified"
                                      : vState.verified
                                        ? "Hash Intact"
                                        : "Mismatch!"}
                                  </Badge>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={verifyingId === rec.id}
                                    onClick={() => void handleVerifyRecord(rec.id)}
                                  >
                                    {verifyingId === rec.id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                    ) : (
                                      <ShieldCheck className="h-3.5 w-3.5 mr-1" />
                                    )}
                                    Verify
                                  </Button>
                                )}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                        {attendanceRecords.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={6} className="h-20 text-center text-muted-foreground">
                              No attendance records available to verify.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === "bulletins" && <ManageBulletins />}

          {activeTab === "exceptions" && (
            <AuditExceptionsPanel mode="auditor" onChanged={loadData} />
          )}

          {activeTab === "roster" && (
            <ShiftRosterPanel mode="ciso" teamMembers={users} onChanged={loadData} />
          )}

          {activeTab === "my-leave" && (
            <div className="space-y-6 max-w-4xl">
              <div className="rounded-md border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-navy">
                Executive leave applications submitted by the CISO are routed directly to the{" "}
                <strong>Managing Director</strong> for approval.
              </div>
              <LeaveForm />
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">My Leave Requests</CardTitle>
                  <CardDescription>Status of your submitted leave requests</CardDescription>
                </CardHeader>
                <CardContent>
                  {myLeaves.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-4">You have not submitted any leave requests yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {myLeaves.map((lv) => (
                        <div key={lv.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
                          <div>
                            <p className="font-medium">{lv.leaveType} ({lv.days} day{lv.days === 1 ? "" : "s"})</p>
                            <p className="text-xs text-muted-foreground">{lv.startDate} to {lv.endDate}</p>
                          </div>
                          <Badge
                            className={
                              lv.status === "approved"
                                ? "bg-green-100 text-green-800"
                                : lv.status === "rejected"
                                  ? "bg-red-100 text-red-800"
                                  : "bg-yellow-100 text-yellow-800"
                            }
                          >
                            {lv.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === "my-attendance" && (
            <div className="space-y-6">
              <TimeTracking employeeRole="executive" officeOnly onAttendanceChange={loadData} />
              <AttendanceHistory />
            </div>
          )}

          {activeTab === "profile" && <UserProfile />}
        </main>
      </div>
    </div>
  )
}
