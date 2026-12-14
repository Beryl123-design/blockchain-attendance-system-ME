"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  LayoutDashboard,
  Network,
  Calendar,
  AlertTriangle,
  FileWarning,
  Receipt,
  BarChart,
  FileText,
  History,
  UserIcon,
  LogOut,
  RefreshCw,
  Building2,
  Shield,
  Users,
  CheckCircle2,
  Wrench,
  Briefcase,
  Crown,
  CalendarPlus,
  CalendarRange,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/use-toast"
import { LeaveManagement } from "@/components/leave-management"
import { LeaveForm } from "@/components/leave-form"
import { IssuesList } from "@/components/issues-list"
import { ReportIssueForm } from "@/components/report-issue-form"
import { AuditExceptionsPanel } from "@/components/audit-exceptions-panel"
import { ExpenseClaimsPanel } from "@/components/expense-claims-panel"
import { WorkOrdersPanel } from "@/components/work-orders-panel"
import { ShiftRosterPanel } from "@/components/office-operations-panel"
import { AnalyticsDashboard } from "@/components/analytics-dashboard"
import { AttendanceReport } from "@/components/attendance-report"
import { TimeTracking } from "@/components/time-tracking"
import { AttendanceHistory } from "@/components/attendance-history"
import { UserProfile } from "@/components/user-profile"
import { NotificationsPanel } from "@/components/notifications-panel"
import { useAuth } from "@/components/auth-provider"
import {
  getUsers,
  getAttendanceRecords,
  getLeaveApplications,
  getIssues,
  getAuditExceptions,
  getPayrolls,
  createAuditLog,
  type AppUser,
  type AttendanceRecord,
  type LeaveApplication,
  type IssueRecord,
  type AuditExceptionRecord,
  type PayrollRecord,
} from "@/lib/api-client"
import {
  DIRECTORATE_DEPARTMENTS_MAP,
  DIRECTORATE_UNITS,
  departmentsMatch,
  formatRoleLabel,
  getReportingSuperiorLabel,
  getSupervisedDepartmentsForDirector,
  normalizeDepartmentName,
  supportsWorkOrders,
} from "@/lib/departments"

export function ExecutiveDashboard() {
  const { profile, signOutUser } = useAuth()
  const isMD = profile?.role === "md"
  const [activeTab, setActiveTab] = useState("overview")
  const [users, setUsers] = useState<AppUser[]>([])
  const [todayAttendance, setTodayAttendance] = useState<AttendanceRecord[]>([])
  const [leaves, setLeaves] = useState<LeaveApplication[]>([])
  const [issues, setIssues] = useState<IssueRecord[]>([])
  const [auditExceptions, setAuditExceptions] = useState<AuditExceptionRecord[]>([])
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([])
  const [isRefreshing, setIsRefreshing] = useState(false)

  const today = new Date().toISOString().split("T")[0]
  const userName = profile?.name || (isMD ? "Managing Director" : "Directorate Head")
  const userEmail = profile?.email || ""
  const directorUnit = normalizeDepartmentName(profile?.department) || "Directorate of Technical & Grid Operations"
  const supervisedDepts = useMemo(
    () => (isMD ? [] : getSupervisedDepartmentsForDirector(directorUnit)),
    [isMD, directorUnit],
  )
  const [selectedComplianceDept, setSelectedComplianceDept] = useState<string>("all")

  const hasFieldOpsDept = useMemo(
    () => supervisedDepts.some((d) => supportsWorkOrders(d)),
    [supervisedDepts],
  )

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsRefreshing(true)
    try {
      const [usersData, attRes, leavesRes, issuesRes, exceptionsData, payrollData] = await Promise.all([
        getUsers(profile).catch(() => [] as AppUser[]),
        getAttendanceRecords({ allUsers: true, date: today }).catch(() => ({ records: [] as AttendanceRecord[] })),
        getLeaveApplications({ allUsers: true }).catch(() => ({ applications: [] as LeaveApplication[] })),
        getIssues({ allUsers: true }).catch(() => ({ issues: [] as IssueRecord[] })),
        getAuditExceptions().catch(() => [] as AuditExceptionRecord[]),
        isMD ? getPayrolls().catch(() => [] as PayrollRecord[]) : Promise.resolve([] as PayrollRecord[]),
      ])

      setUsers(usersData)
      setTodayAttendance(attRes.records)
      setLeaves(leavesRes.applications)
      setIssues(issuesRes.issues)
      setAuditExceptions(exceptionsData)
      setPayrolls(payrollData)
    } catch (error) {
      console.error("Failed to load executive dashboard data:", error)
      toast({
        title: "Sync Error",
        description: "Unable to load live executive metrics.",
        variant: "destructive",
      })
    } finally {
      setIsRefreshing(false)
    }
  }, [profile, today, isMD])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleSignOut = async () => {
    if (profile) {
      await createAuditLog({
        eventType: "Logout",
        description: `${profile.name} signed out of the ${isMD ? "Managing Director" : directorUnit} executive portal`,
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

  const userById = useMemo(() => {
    const map = new Map<string, AppUser>()
    for (const u of users) {
      map.set(u.uid, u)
      map.set(u.id, u)
    }
    return map
  }, [users])

  const presentUserIds = useMemo(() => new Set(todayAttendance.map((r) => r.userId)), [todayAttendance])

  // Directorate-scoped staff and direct reports (Dept Heads + HR + System Admin in supervisedDepts)
  const directorateStaff = useMemo(() => {
    if (isMD) return users
    return users.filter((u) => supervisedDepts.some((d) => departmentsMatch(u.department, d)))
  }, [isMD, users, supervisedDepts])

  const directorateDirectReports = useMemo(() => {
    if (isMD) {
      return users.filter(
        (u) =>
          u.role === "director" ||
          u.role === "ciso" ||
          (u.role === "supervisor" && departmentsMatch(u.department, "Internal Audit")),
      )
    }
    return directorateStaff.filter((u) => u.role === "supervisor" || u.role === "hr" || u.role === "admin")
  }, [isMD, users, directorateStaff])

  const directorateUserIds = useMemo(
    () => directorateStaff.flatMap((u) => [u.uid, u.id]),
    [directorateStaff],
  )

  const scopedPresentCount = useMemo(
    () => directorateStaff.filter((u) => presentUserIds.has(u.uid) || presentUserIds.has(u.id)).length,
    [directorateStaff, presentUserIds],
  )

  const attendanceRatePct =
    directorateStaff.length > 0 ? Math.round((scopedPresentCount / directorateStaff.length) * 100) : 0

  // Pending leaves awaiting THIS executive's approval
  const pendingApprovalLeavesCount = useMemo(() => {
    return leaves.filter((lv) => {
      if (lv.status !== "pending") return false
      if (profile && (lv.userId === profile.uid || lv.userId === profile.id)) return false
      const applicant = userById.get(lv.userId)
      const applicantRole = applicant?.role || "employee"
      const applicantDept = normalizeDepartmentName(applicant?.department || lv.department)
      if (isMD) {
        return (
          applicantRole === "director" ||
          applicantRole === "ciso" ||
          (applicantRole === "supervisor" && departmentsMatch(applicantDept, "Internal Audit"))
        )
      }
      return (
        (applicantRole === "supervisor" || applicantRole === "hr" || applicantRole === "admin") &&
        supervisedDepts.some((d) => departmentsMatch(applicantDept, d))
      )
    }).length
  }, [leaves, profile, userById, isMD, supervisedDepts])

  // Open issues routed to THIS executive
  const openExecutiveIssuesCount = useMemo(() => {
    return issues.filter((iss) => {
      if (iss.status === "solved" || iss.status === "closed") return false
      if (isMD) {
        return iss.routingTarget === "md" || (Boolean(iss.escalated) && iss.routingTarget === "director")
      }
      return (
        iss.routingTarget === "director" &&
        !iss.escalated &&
        supervisedDepts.some((d) => departmentsMatch(iss.department, d))
      )
    }).length
  }, [issues, isMD, supervisedDepts])

  // Open compliance exceptions in scope
  const openComplianceCount = useMemo(() => {
    return auditExceptions.filter((ex) => {
      if (ex.status === "closed") return false
      if (isMD) return true
      return supervisedDepts.some((d) => departmentsMatch(ex.targetDepartment, d))
    }).length
  }, [auditExceptions, isMD, supervisedDepts])

  const myLeaves = useMemo(
    () => (profile ? leaves.filter((l) => l.userId === profile.uid || l.userId === profile.id) : []),
    [leaves, profile],
  )

  // Managing Director 4-Directorate rollup
  const directorateCards = useMemo(() => {
    return DIRECTORATE_UNITS.map((dirName) => {
      const depts = DIRECTORATE_DEPARTMENTS_MAP[dirName] || []
      const head = users.find((u) => u.role === "director" && departmentsMatch(u.department, dirName))
      const staff = users.filter((u) => depts.some((d) => departmentsMatch(u.department, d)))
      const present = staff.filter((u) => presentUserIds.has(u.uid) || presentUserIds.has(u.id)).length
      const deptHeads = staff.filter((u) => u.role === "supervisor" || u.role === "hr")
      const sysAdmins = staff.filter((u) => u.role === "admin")
      const openIssuesInDir = issues.filter(
        (i) => i.status !== "solved" && i.status !== "closed" && depts.some((d) => departmentsMatch(i.department, d)),
      ).length
      return {
        name: dirName,
        shortName: dirName.replace(/^Directorate of /, ""),
        depts,
        head,
        staffCount: staff.length,
        presentCount: present,
        deptHeadsCount: deptHeads.length,
        sysAdminCount: sysAdmins.length,
        openIssuesCount: openIssuesInDir,
      }
    })
  }, [users, presentUserIds, issues])

  const cisoUser = useMemo(() => users.find((u) => u.role === "ciso"), [users])
  const internalAuditHead = useMemo(
    () => users.find((u) => u.role === "supervisor" && departmentsMatch(u.department, "Internal Audit")),
    [users],
  )

  const navItems = useMemo(() => {
    const items: { id: string; label: string; icon: typeof LayoutDashboard }[] = [
      { id: "overview", label: isMD ? "Executive Board" : "Directorate Overview", icon: LayoutDashboard },
    ]
    if (isMD) {
      items.push({ id: "org-chart", label: "Org Hierarchy", icon: Network })
    }
    items.push({
      id: "leave",
      label: pendingApprovalLeavesCount > 0 ? `Leave Approvals (${pendingApprovalLeavesCount})` : "Leave Approvals",
      icon: Calendar,
    })
    items.push({
      id: "issues",
      label: openExecutiveIssuesCount > 0 ? `Escalations & Issues (${openExecutiveIssuesCount})` : "Escalations & Issues",
      icon: AlertTriangle,
    })
    if (!isMD && hasFieldOpsDept) {
      items.push({ id: "work-orders", label: "Field Work Orders", icon: Wrench })
    }
    items.push({
      id: "compliance",
      label: openComplianceCount > 0 ? `Compliance (${openComplianceCount})` : "Compliance",
      icon: FileWarning,
    })
    if (isMD) {
      items.push({ id: "finance-oversight", label: "Finance & Claims", icon: Receipt })
      items.push({ id: "analytics", label: "Analytics", icon: BarChart })
    }
    items.push({
      id: "roster",
      label: isMD ? "Shift Roster" : "Directorate Roster",
      icon: CalendarRange,
    })
    items.push({ id: "reports", label: "Attendance Reports", icon: FileText })
    if (!isMD) {
      items.push({ id: "my-leave", label: "My Leave", icon: CalendarPlus })
    }
    items.push(
      { id: "my-attendance", label: "My Attendance", icon: History },
      { id: "profile", label: "Profile", icon: UserIcon },
    )
    return items
  }, [isMD, pendingApprovalLeavesCount, openExecutiveIssuesCount, hasFieldOpsDept, openComplianceCount])

  const reportingLine = getReportingSuperiorLabel(profile?.role, profile?.department)

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Sidebar */}
      <aside className="w-64 bg-navy text-white border-r border-slate-800 hidden md:flex flex-col">
        <div className="p-6 border-b border-white/10">
          <div className="flex items-center space-x-3">
            <Avatar className="h-10 w-10 bg-steel-blue text-white">
              <AvatarFallback className="bg-steel-blue text-white font-semibold">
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
              <p className="text-xs text-white/70 truncate">{userEmail}</p>
              <Badge className="mt-1 text-[10px] bg-white/15 text-white border border-white/25 hover:bg-white/15">
                {isMD ? "Managing Director" : "Directorate Head"}
              </Badge>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-white/70 leading-snug">
            {isMD ? "ECG Accra West Executive Apex" : directorUnit.replace(/^Directorate of /, "")}
            <br />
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
                    ? "bg-steel-blue text-white hover:bg-steel-blue/90 hover:text-white"
                    : "text-white/80 hover:bg-white/10 hover:text-white"
                }`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon className="mr-2 h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Button>
            )
          })}
        </nav>

        <div className="p-4 border-t border-white/10">
          <Button
            variant="outline"
            className="w-full justify-start border-white/20 bg-transparent text-red-300 hover:bg-red-950/40 hover:text-red-200"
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
                {navItems.find((i) => i.id === activeTab)?.label || (isMD ? "Executive Board" : directorUnit)}
              </h1>
              <Badge variant="outline" className="hidden sm:inline-flex border-blue-200 bg-blue-50 text-steel-blue text-[11px]">
                {isMD ? "Executive Management" : directorUnit.replace(/^Directorate of /, "")}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {isMD
                ? "Organization-wide oversight across 4 Directorates, 15 Departments, Independent CISO, and Internal Audit"
                : `Overseeing ${supervisedDepts.join(" · ")}`}
            </p>
          </div>
          <div className="flex items-center space-x-3 shrink-0">
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={isRefreshing}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <NotificationsPanel
              onNavigate={(category) => {
                if (category === "leave") setActiveTab("leave")
                else setActiveTab("issues")
              }}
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
              className={activeTab === item.id ? "bg-steel-blue text-white shrink-0" : "shrink-0"}
              onClick={() => setActiveTab(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        <main className="flex-1 p-6 space-y-6">
          {activeTab === "overview" && (
            <>
              {/* 4 Executive KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      {isMD ? "Total ECG Workforce" : "Directorate Workforce"}
                    </CardTitle>
                    <Users className="h-4 w-4 text-steel-blue" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-navy">{directorateStaff.length}</div>
                    <p className="text-xs text-muted-foreground">
                      {scopedPresentCount} clocked in today ({attendanceRatePct}%)
                    </p>
                  </CardContent>
                </Card>

                <Card
                  className="cursor-pointer hover:border-amber-300 transition-colors"
                  onClick={() => setActiveTab("leave")}
                >
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      {isMD ? "Executive Leave Queue" : "Leadership Leave Queue"}
                    </CardTitle>
                    <Calendar className="h-4 w-4 text-amber-600" />
                  </CardHeader>
                  <CardContent>
                    <div className={`text-2xl font-bold ${pendingApprovalLeavesCount > 0 ? "text-amber-600" : "text-navy"}`}>
                      {pendingApprovalLeavesCount}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {isMD ? "Directors, CISO & Audit Head" : "Dept Heads, HR & System Admin"}
                    </p>
                  </CardContent>
                </Card>

                <Card
                  className="cursor-pointer hover:border-red-300 transition-colors"
                  onClick={() => setActiveTab("issues")}
                >
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      {isMD ? "Executive Escalations" : "Directorate Issues"}
                    </CardTitle>
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                  </CardHeader>
                  <CardContent>
                    <div className={`text-2xl font-bold ${openExecutiveIssuesCount > 0 ? "text-red-600" : "text-navy"}`}>
                      {openExecutiveIssuesCount}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {isMD ? "Escalated by Directors / CISO" : "Reported by Dept Heads & Admin"}
                    </p>
                  </CardContent>
                </Card>

                <Card
                  className="cursor-pointer hover:border-steel-blue transition-colors"
                  onClick={() => setActiveTab("compliance")}
                >
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Open Compliance Findings</CardTitle>
                    <FileWarning className="h-4 w-4 text-steel-blue" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-navy">{openComplianceCount}</div>
                    <p className="text-xs text-muted-foreground">
                      {isMD ? "Internal Audit & CISO findings" : "Exceptions targeting your units"}
                    </p>
                  </CardContent>
                </Card>
              </div>

              {isMD ? (
                <>
                  {/* 4-Directorate Scorecard */}
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-base font-semibold text-navy flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-steel-blue" />
                        4 Executive Directorates
                      </h2>
                      <Button variant="outline" size="sm" onClick={() => setActiveTab("org-chart")}>
                        <Network className="mr-1.5 h-3.5 w-3.5" />
                        View Full Hierarchy Board
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {directorateCards.map((dir) => (
                        <Card key={dir.name} className="border-slate-200">
                          <CardHeader className="pb-2">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <CardTitle className="text-base text-navy">{dir.shortName}</CardTitle>
                                <CardDescription>
                                  Director:{" "}
                                  <strong className="text-slate-800">
                                    {dir.head ? dir.head.name : "Unassigned (Seed Executive Board)"}
                                  </strong>
                                </CardDescription>
                              </div>
                              <Badge variant="outline" className="bg-blue-50 text-steel-blue shrink-0">
                                {dir.staffCount} staff
                              </Badge>
                            </div>
                          </CardHeader>
                          <CardContent className="space-y-3">
                            <div className="flex flex-wrap gap-1.5">
                              {dir.depts.map((dept) => (
                                <Badge key={dept} variant="secondary" className="text-[11px] font-normal">
                                  {dept}
                                </Badge>
                              ))}
                            </div>
                            <div className="grid grid-cols-3 gap-2 pt-2 border-t text-xs">
                              <div>
                                <span className="text-muted-foreground block">Present Today</span>
                                <span className="font-semibold text-emerald-700">
                                  {dir.presentCount} / {dir.staffCount}
                                </span>
                              </div>
                              <div>
                                <span className="text-muted-foreground block">Unit Leaders</span>
                                <span className="font-semibold text-navy">
                                  {dir.deptHeadsCount} Head{dir.deptHeadsCount === 1 ? "" : "s"}
                                  {dir.sysAdminCount > 0 ? ` + ${dir.sysAdminCount} Admin` : ""}
                                </span>
                              </div>
                              <div>
                                <span className="text-muted-foreground block">Open Issues</span>
                                <span className={`font-semibold ${dir.openIssuesCount > 0 ? "text-amber-700" : "text-navy"}`}>
                                  {dir.openIssuesCount}
                                </span>
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </div>

                  {/* Independent Assurance Functions (CISO + Internal Audit) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Card className="border-emerald-200 bg-emerald-50/30">
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <CardTitle className="text-base text-navy flex items-center gap-2">
                            <Shield className="h-4 w-4 text-emerald-700" />
                            Information Security (CISO Office)
                          </CardTitle>
                          <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Independent of IT</Badge>
                        </div>
                        <CardDescription>
                          Direct report to Managing Director · Audits System Administration &amp; Blockchain Integrity
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="text-sm flex items-center justify-between">
                        <div>
                          <p className="font-medium text-navy">{cisoUser?.name || "Not yet assigned"}</p>
                          <p className="text-xs text-muted-foreground">{cisoUser?.email || "Seed via Dept Coverage & Seed"}</p>
                        </div>
                        <Badge variant="outline" className="text-xs">
                          {issues.filter((i) => i.routingTarget === "ciso" && i.status !== "solved" && i.status !== "closed").length} active sec incidents
                        </Badge>
                      </CardContent>
                    </Card>

                    <Card className="border-indigo-200 bg-indigo-50/30">
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <CardTitle className="text-base text-navy flex items-center gap-2">
                            <FileWarning className="h-4 w-4 text-indigo-700" />
                            Internal Audit Unit
                          </CardTitle>
                          <Badge className="bg-indigo-100 text-indigo-800 hover:bg-indigo-100">Audit Independence</Badge>
                        </div>
                        <CardDescription>
                          Functional report to Managing Director · Independent financial &amp; attendance audits
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="text-sm flex items-center justify-between">
                        <div>
                          <p className="font-medium text-navy">{internalAuditHead?.name || "Not yet assigned"}</p>
                          <p className="text-xs text-muted-foreground">{internalAuditHead?.email || "Seed via Dept Coverage & Seed"}</p>
                        </div>
                        <Badge variant="outline" className="text-xs">
                          {openComplianceCount} open finding{openComplianceCount === 1 ? "" : "s"}
                        </Badge>
                      </CardContent>
                    </Card>
                  </div>
                </>
              ) : (
                <>
                  {/* Directorate Head: Direct Reports (Dept Heads, HR, System Admin) */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base text-navy flex items-center gap-2">
                        <Briefcase className="h-4 w-4 text-steel-blue" />
                        Direct Reports — Department Heads &amp; Platform Operators
                      </CardTitle>
                      <CardDescription>
                        Leaders reporting operationally to {directorUnit} (their leaves and operational escalations route to you)
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="rounded-md border overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Leader</TableHead>
                              <TableHead>Department</TableHead>
                              <TableHead>Role</TableHead>
                              <TableHead>Job Title</TableHead>
                              <TableHead>Today</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {directorateDirectReports.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={5} className="h-20 text-center text-muted-foreground">
                                  No Department Heads or Administrators assigned in this Directorate yet.
                                </TableCell>
                              </TableRow>
                            ) : (
                              directorateDirectReports.map((leader) => {
                                const isPresent = presentUserIds.has(leader.uid) || presentUserIds.has(leader.id)
                                return (
                                  <TableRow key={leader.id}>
                                    <TableCell>
                                      <div className="font-medium">{leader.name}</div>
                                      <div className="text-xs text-muted-foreground">{leader.email}</div>
                                    </TableCell>
                                    <TableCell>{leader.department}</TableCell>
                                    <TableCell>
                                      <Badge
                                        variant="outline"
                                        className={
                                          leader.role === "admin"
                                            ? "border-amber-300 bg-amber-50 text-amber-900 text-xs"
                                            : "border-blue-200 bg-blue-50 text-steel-blue text-xs"
                                        }
                                      >
                                        {formatRoleLabel(leader.role, leader.department)}
                                      </Badge>
                                    </TableCell>
                                    <TableCell className="text-sm">{leader.jobTitle}</TableCell>
                                    <TableCell>
                                      {isPresent ? (
                                        <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
                                          <CheckCircle2 className="mr-1 h-3 w-3" />
                                          Present
                                        </Badge>
                                      ) : (
                                        <Badge variant="secondary">Not Clocked In</Badge>
                                      )}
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

                  {/* Per-Department Breakdown Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {supervisedDepts.map((dept) => {
                      const deptStaff = users.filter((u) => departmentsMatch(u.department, dept))
                      const deptPresent = deptStaff.filter((u) => presentUserIds.has(u.uid) || presentUserIds.has(u.id)).length
                      const deptHead = deptStaff.find((u) => u.role === "supervisor" || u.role === "hr")
                      const deptOpenIssues = issues.filter(
                        (i) => i.status !== "solved" && i.status !== "closed" && departmentsMatch(i.department, dept),
                      ).length
                      return (
                        <Card key={dept}>
                          <CardHeader className="pb-2">
                            <CardTitle className="text-sm font-semibold text-navy">{dept}</CardTitle>
                            <CardDescription className="text-xs">
                              Head: {deptHead ? deptHead.name : "Unassigned"}
                            </CardDescription>
                          </CardHeader>
                          <CardContent className="flex items-center justify-between text-xs pt-1">
                            <div>
                              <span className="text-muted-foreground block">Present</span>
                              <span className="font-semibold text-emerald-700 text-sm">
                                {deptPresent} / {deptStaff.length}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-muted-foreground block">Open Issues</span>
                              <span className="font-semibold text-navy text-sm">{deptOpenIssues}</span>
                            </div>
                          </CardContent>
                        </Card>
                      )
                    })}
                  </div>
                </>
              )}
            </>
          )}

          {activeTab === "org-chart" && isMD && (
            <div className="space-y-6">
              {/* Tier 1: Managing Director */}
              <Card className="border-steel-blue bg-navy text-white">
                <CardContent className="pt-5 pb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-11 rounded-full bg-steel-blue flex items-center justify-center shrink-0">
                      <Crown className="h-5 w-5 text-white" />
                    </div>
                    <div>
                      <Badge className="bg-white/15 text-white text-[10px] mb-1 hover:bg-white/15">
                        Tier 1 · Executive Apex
                      </Badge>
                      <h3 className="font-bold text-base">{userName} — Managing Director</h3>
                      <p className="text-xs text-white/75">{userEmail} · Executive Management</p>
                    </div>
                  </div>
                  <div className="text-xs text-white/80 sm:text-right">
                    <div>{users.length} Total Staff</div>
                    <div>4 Directorates · 15 Departments · Independent CISO &amp; Audit</div>
                  </div>
                </CardContent>
              </Card>

              {/* Tier 1B: Independent Oversight Direct Reports */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card className="border-emerald-300 bg-emerald-50/40">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <Badge className="bg-emerald-700 text-white hover:bg-emerald-700 text-[10px]">
                        Independent Security Governance
                      </Badge>
                      <span className="text-xs text-emerald-900 font-medium">Direct to MD</span>
                    </div>
                    <CardTitle className="text-base text-navy mt-1">
                      {cisoUser ? cisoUser.name : "CISO (Not Seeded)"}
                    </CardTitle>
                    <CardDescription>
                      Chief Information Security Officer · Information Security (CISO Office)
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="text-xs text-slate-700">
                    Independently monitors System Administrator actions, blockchain hash integrity, security advisories, and cyber incidents.
                  </CardContent>
                </Card>

                <Card className="border-indigo-300 bg-indigo-50/40">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <Badge className="bg-indigo-700 text-white hover:bg-indigo-700 text-[10px]">
                        Independent Assurance
                      </Badge>
                      <span className="text-xs text-indigo-900 font-medium">Direct to MD</span>
                    </div>
                    <CardTitle className="text-base text-navy mt-1">
                      {internalAuditHead ? internalAuditHead.name : "Internal Audit Head (Not Seeded)"}
                    </CardTitle>
                    <CardDescription>
                      Department Head · Internal Audit ({users.filter((u) => departmentsMatch(u.department, "Internal Audit")).length} staff)
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="text-xs text-slate-700">
                    Issues formal audit exceptions, verifies payroll &amp; allowance claims, and audits attendance compliance independently of Finance.
                  </CardContent>
                </Card>
              </div>

              {/* Tier 2 & 3: 4 Directorates -> 15 Departments */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {directorateCards.map((dir) => (
                  <Card key={`org-${dir.name}`} className="border-slate-200">
                    <CardHeader className="bg-slate-50 border-b pb-3">
                      <Badge variant="outline" className="w-fit text-[10px] border-steel-blue/40 text-steel-blue bg-white mb-1">
                        Tier 2 · Directorate
                      </Badge>
                      <CardTitle className="text-base text-navy">{dir.name}</CardTitle>
                      <CardDescription>
                        Director: <strong className="text-navy">{dir.head ? `${dir.head.name} (${dir.head.email})` : "Unassigned"}</strong>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-2.5">
                      {dir.depts.map((dept) => {
                        const deptUsers = users.filter((u) => departmentsMatch(u.department, dept))
                        const head = deptUsers.find((u) => u.role === "supervisor" || u.role === "hr")
                        const admins = deptUsers.filter((u) => u.role === "admin")
                        const employees = deptUsers.filter((u) => u.role === "employee")
                        return (
                          <div key={dept} className="rounded-md border p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-navy">{dept}</p>
                              <p className="text-xs text-muted-foreground truncate">
                                Head: {head ? head.name : "Missing"}
                                {admins.length > 0 ? ` · System Admin: ${admins.map((a) => a.name).join(", ")}` : ""}
                              </p>
                            </div>
                            <Badge variant="secondary" className="text-xs shrink-0 w-fit">
                              {employees.length} staff · {deptUsers.length} total
                            </Badge>
                          </div>
                        )
                      })}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {activeTab === "leave" && (
            <LeaveManagement
              userRole={isMD ? "md" : "director"}
              directorDepartments={isMD ? undefined : supervisedDepts}
            />
          )}

          {activeTab === "issues" && (
            <IssuesList
              mode={isMD ? "md" : "director"}
              directorDepartments={isMD ? undefined : supervisedDepts}
              headerAction={<ReportIssueForm onSubmitted={loadData} />}
              onChanged={loadData}
            />
          )}

          {activeTab === "work-orders" && !isMD && hasFieldOpsDept && (
            <WorkOrdersPanel mode="admin" teamMembers={directorateStaff} onChanged={loadData} />
          )}

          {activeTab === "compliance" && (
            isMD ? (
              <AuditExceptionsPanel mode="auditor" onChanged={loadData} />
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-white p-4">
                  <div>
                    <p className="font-semibold text-sm text-navy">Inspect Department Compliance Findings</p>
                    <p className="text-xs text-muted-foreground">
                      Select a department in {directorUnit} to view or submit remediation for audit/security exceptions
                    </p>
                  </div>
                  <Select value={selectedComplianceDept} onValueChange={setSelectedComplianceDept}>
                    <SelectTrigger className="w-[280px]">
                      <SelectValue placeholder="Select department" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">
                        All Departments ({openComplianceCount > 0 ? `${openComplianceCount} active` : `${supervisedDepts.length} units`})
                      </SelectItem>
                      {supervisedDepts.map((dept) => {
                        const deptActiveCount = auditExceptions.filter(
                          (ex) => ex.status !== "closed" && departmentsMatch(ex.targetDepartment, dept),
                        ).length
                        return (
                          <SelectItem key={dept} value={dept}>
                            {deptActiveCount > 0 ? `${dept} (${deptActiveCount})` : dept}
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <AuditExceptionsPanel
                  mode="department"
                  department={selectedComplianceDept === "all" ? undefined : selectedComplianceDept}
                  departments={selectedComplianceDept === "all" ? supervisedDepts : undefined}
                  scopeLabel={selectedComplianceDept === "all" ? `All Departments (${directorUnit.replace(/^Directorate of /, "")})` : undefined}
                  onChanged={loadData}
                />
              </div>
            )
          )}

          {activeTab === "finance-oversight" && isMD && (
            <div className="space-y-6">
              <ExpenseClaimsPanel mode="audit" onChanged={loadData} />
              <Card>
                <CardHeader>
                  <CardTitle className="text-base text-navy">Recent Payroll Batches (Executive Read-Only)</CardTitle>
                  <CardDescription>Summary of processed payroll batches across ECG</CardDescription>
                </CardHeader>
                <CardContent>
                  {payrolls.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-4">No payroll batches recorded yet.</p>
                  ) : (
                    <div className="rounded-md border overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Period</TableHead>
                            <TableHead>Staff Count</TableHead>
                            <TableHead>Total Payroll (GHS)</TableHead>
                            <TableHead>Status</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {payrolls.slice(0, 10).map((p) => (
                            <TableRow key={p.id}>
                              <TableCell className="font-medium">{p.month}</TableCell>
                              <TableCell>{p.employeeCount || 0}</TableCell>
                              <TableCell>GHS {Number(p.totalAmount || 0).toLocaleString()}</TableCell>
                              <TableCell>
                                <Badge variant="outline" className="capitalize">
                                  {p.status}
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
            </div>
          )}

          {activeTab === "analytics" && isMD && <AnalyticsDashboard />}

          {activeTab === "roster" && (
            <ShiftRosterPanel
              mode={isMD ? "md" : "director"}
              supervisedDepartments={isMD ? undefined : supervisedDepts}
              teamMembers={isMD ? users : directorateStaff}
              onChanged={loadData}
            />
          )}

          {activeTab === "reports" && (
            <AttendanceReport allowedUserIds={isMD ? undefined : directorateUserIds} />
          )}

          {activeTab === "my-leave" && !isMD && (
            <div className="space-y-6 max-w-4xl">
              <div className="rounded-md border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-navy">
                Leave requests submitted by a Directorate Head route directly to the{" "}
                <strong>Managing Director</strong> for executive approval.
              </div>
              <LeaveForm />
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">My Leave Requests</CardTitle>
                  <CardDescription>Status of your submitted executive leave requests</CardDescription>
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
