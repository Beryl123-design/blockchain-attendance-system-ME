"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { toast } from "@/components/ui/use-toast"
import {
  LayoutDashboard,
  Users,
  Settings,
  LogOut,
  UserCheck,
  UserX,
  Calendar,
  AlertTriangle,
  UserPlus,
  Bell,
  FileText,
  Clock,
  RefreshCw,
  Shield,
  Database,
  Save,
  BarChart,
  UserIcon,
  ExternalLink,
  MapPin,
  Wrench,
  Receipt,
  HardHat,
  Laptop,
  FileWarning,
  ClipboardList,
  CalendarRange,
  Sparkles,
  Map as MapIcon,
  Compass,
  Loader2,
} from "lucide-react"
import { AddUserForm } from "@/components/add-user-form"
import { UsersList } from "@/components/users-list"
import { ManageBulletins } from "@/components/manage-bulletins"
import { IssuesList } from "@/components/issues-list"
import { ReportIssueForm } from "@/components/report-issue-form"
import { LeaveForm } from "@/components/leave-form"
import { AttendanceChart } from "@/components/attendance-chart"
import { AnalyticsDashboard } from "@/components/analytics-dashboard"
import { UserProfile } from "@/components/user-profile"
import { TimeTracking } from "@/components/time-tracking"
import { AttendanceHistory } from "@/components/attendance-history"
import { NotificationsPanel } from "@/components/notifications-panel"
import { BlockchainLedgerCard } from "@/components/blockchain-ledger-card"
import { WorkOrdersPanel } from "@/components/work-orders-panel"
import { ExpenseClaimsPanel } from "@/components/expense-claims-panel"
import { SafetyChecklistsPanel } from "@/components/safety-checklists-panel"
import { ITRequestsPanel } from "@/components/it-requests-panel"
import { AuditExceptionsPanel } from "@/components/audit-exceptions-panel"
import { OfficeRequisitionsPanel, ShiftRosterPanel } from "@/components/office-operations-panel"
import { DepartmentSeederPanel } from "@/components/department-seeder-panel"
import { SupervisorFieldInspector } from "@/components/supervisor-field-inspector"
import { OsmMapView, type OsmMapPin } from "@/components/osm-map-view"
import { getOsmExternalUrl } from "@/lib/osm-geocoder"
import { analyzeDepartmentCoverage, syncLiveOperationalGpsData } from "@/lib/department-seed"
import { useAuth } from "@/components/auth-provider"
import {
  getUsers,
  getAttendanceRecords,
  getLeaveApplications,
  getIssues,
  getWorkOrders,
  getExpenseClaims,
  getSafetyChecklists,
  getITRequests,
  getAuditExceptions,
  getOfficeRequisitions,
  getShiftRosters,
  getAuditLogs,
  getSettings,
  saveSettings,
  createAuditLog,
  type AppUser,
  type AttendanceRecord,
  type LeaveApplication,
  type WorkOrderRecord,
  type ExpenseClaimRecord,
  type SafetyChecklistRecord,
  type ITRequestRecord,
  type AuditExceptionRecord,
  type OfficeRequisitionRecord,
  type ShiftRosterRecord,
  type AuditLogRecord,
} from "@/lib/api-client"
import { computeDayAttendanceSummary } from "@/lib/shift-schedule"

interface AdminSettings {
  workStartTime: string
  workEndTime: string
  breakStartTime: string
  breakEndTime: string
  lateThreshold: string
  gracePeriod: string
  autoClockOut: boolean
  requireEmergencyApproval: boolean
  weekendWork: boolean
  emailNotifications: boolean
  smsNotifications: boolean
  blockchainSync: boolean
  blockchainNetwork: string
  backupFrequency: string
  dataRetention: string
  twoFactorAuth: boolean
  ipRestriction: boolean
  companyName: string
  companyEmail: string
  companyAddress: string
}

const DEFAULT_ADMIN_SETTINGS: AdminSettings = {
  workStartTime: "08:00",
  workEndTime: "17:00",
  breakStartTime: "12:00",
  breakEndTime: "13:00",
  lateThreshold: "15",
  gracePeriod: "5",
  autoClockOut: true,
  requireEmergencyApproval: true,
  weekendWork: false,
  emailNotifications: true,
  smsNotifications: false,
  blockchainSync: true,
  blockchainNetwork: "sepolia",
  backupFrequency: "daily",
  dataRetention: "365",
  twoFactorAuth: true,
  ipRestriction: false,
  companyName: "Electricity Company of Ghana (Accra West - Avenor)",
  companyEmail: "admin@ecggh.com",
  companyAddress: "Avenor, Accra West Region, Ghana",
}

interface AdminDashboardProps {
  onSwitchView?: (role: "hr" | "supervisor" | "employee") => void
}

export function AdminDashboard({ onSwitchView }: AdminDashboardProps = {}) {
  const { profile, signOutUser } = useAuth()
  const [activeTab, setActiveTab] = useState("dashboard")
  const [showEmployeeList, setShowEmployeeList] = useState<string | null>(null)
  const [users, setUsers] = useState<AppUser[]>([])
  const [todayAttendance, setTodayAttendance] = useState<AttendanceRecord[]>([])
  const [allAttendance, setAllAttendance] = useState<AttendanceRecord[]>([])
  const [workOrders, setWorkOrders] = useState<WorkOrderRecord[]>([])
  const [pendingCalloutsCount, setPendingCalloutsCount] = useState(0)
  const [leaveApplications, setLeaveApplications] = useState<LeaveApplication[]>([])
  const [shiftRosters, setShiftRosters] = useState<ShiftRosterRecord[]>([])
  const [openIssuesCount, setOpenIssuesCount] = useState(0)
  const [openWorkOrdersCount, setOpenWorkOrdersCount] = useState(0)
  const [pendingClaimsCount, setPendingClaimsCount] = useState(0)
  const [flaggedSafetyCount, setFlaggedSafetyCount] = useState(0)
  const [pendingITRequestsCount, setPendingITRequestsCount] = useState(0)
  const [openAuditExceptionsCount, setOpenAuditExceptionsCount] = useState(0)
  const [pendingRequisitionsCount, setPendingRequisitionsCount] = useState(0)
  const [recentActivities, setRecentActivities] = useState<AuditLogRecord[]>([])
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isSyncingGps, setIsSyncingGps] = useState(false)
  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const [settings, setSettings] = useState<AdminSettings>(DEFAULT_ADMIN_SETTINGS)

  const today = new Date().toISOString().split("T")[0]

  const loadDashboardData = useCallback(async () => {
    if (!profile) return
    setIsRefreshing(true)
    try {
      const [
        usersData,
        attendanceRes,
        allAttendanceRes,
        leavesRes,
        issuesRes,
        workOrdersData,
        claimsData,
        safetyData,
        itRequestsData,
        auditExceptionsData,
        requisitionsData,
        shiftRostersData,
        logsData,
        savedSettings,
      ] = await Promise.all([
        getUsers(profile),
        getAttendanceRecords({ allUsers: true, date: today }),
        getAttendanceRecords({ allUsers: true }),
        getLeaveApplications({ allUsers: true }),
        getIssues({ allUsers: true }),
        getWorkOrders({ allUsers: true }).catch(() => [] as WorkOrderRecord[]),
        getExpenseClaims({ allUsers: true }).catch(() => [] as ExpenseClaimRecord[]),
        getSafetyChecklists({ allUsers: true }).catch(() => [] as SafetyChecklistRecord[]),
        getITRequests({ allUsers: true }).catch(() => [] as ITRequestRecord[]),
        getAuditExceptions().catch(() => [] as AuditExceptionRecord[]),
        getOfficeRequisitions({ allUsers: true }).catch(() => [] as OfficeRequisitionRecord[]),
        getShiftRosters({ allUsers: true }).catch(() => [] as ShiftRosterRecord[]),
        getAuditLogs({ allUsers: true, max: 20 }),
        getSettings<AdminSettings>("admin", DEFAULT_ADMIN_SETTINGS),
      ])

      setUsers(usersData)
      setTodayAttendance(attendanceRes.records)
      setAllAttendance(allAttendanceRes.records)
      setWorkOrders(workOrdersData)
      setShiftRosters(shiftRostersData)
      setPendingCalloutsCount(
        allAttendanceRes.records.filter(
          (r) => (Boolean(r.checkOut) || r.status === "out") && r.approvalStatus === "pending",
        ).length,
      )
      setLeaveApplications(leavesRes.applications)
      setOpenIssuesCount(
        issuesRes.issues.filter(
          (i) =>
            (i.routingTarget === "admin" ||
              (Boolean(i.escalated) &&
                i.routingTarget !== "director" &&
                i.routingTarget !== "ciso" &&
                i.routingTarget !== "md")) &&
            i.status !== "solved" &&
            i.status !== "closed",
        ).length,
      )
      setOpenWorkOrdersCount(
        workOrdersData.filter((w) => w.status !== "completed" && w.status !== "cancelled").length,
      )
      setPendingClaimsCount(claimsData.filter((c) => c.status === "pending").length)
      setFlaggedSafetyCount(
        safetyData.filter((s) => s.status === "action_required" || (s.incidentFlag && s.status !== "closed")).length,
      )
      setPendingITRequestsCount(itRequestsData.filter((r) => r.status === "pending").length)
      setOpenAuditExceptionsCount(
        auditExceptionsData.filter((e) => e.status === "open" || e.status === "remediation_submitted").length,
      )
      setPendingRequisitionsCount(requisitionsData.filter((r) => r.status === "pending").length)
      setRecentActivities(logsData)
      setSettings({ ...DEFAULT_ADMIN_SETTINGS, ...savedSettings })
    } catch (error) {
      console.error("Failed to load admin dashboard data:", error)
      toast({
        title: "Data Sync Error",
        description: "Unable to load live dashboard metrics. Please try refreshing.",
        variant: "destructive",
      })
    } finally {
      setIsRefreshing(false)
    }
  }, [profile, today])

  useEffect(() => {
    loadDashboardData()
  }, [loadDashboardData])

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

  const handleSaveSettings = async () => {
    setIsSavingSettings(true)
    try {
      await Promise.all([
        saveSettings("admin", "admin", settings),
        saveSettings("schedule", "admin", {
          workStartTime: settings.workStartTime,
          workEndTime: settings.workEndTime,
          breakStartTime: settings.breakStartTime,
          breakEndTime: settings.breakEndTime,
          lateThreshold: settings.lateThreshold,
          gracePeriod: settings.gracePeriod,
          requireEmergencyApproval: settings.requireEmergencyApproval,
        }),
      ])
      await createAuditLog({
        eventType: "Settings Updated",
        description: `${profile?.name || "Admin"} updated system settings (${settings.workStartTime}–${settings.workEndTime}, emergency approval ${settings.requireEmergencyApproval ? "on" : "optional"})`,
        userRole: profile?.role || "admin",
        userName: profile?.name,
        userEmail: profile?.email,
      })
      toast({
        title: "Settings Saved",
        description: "ECG schedule policy and system settings have been saved.",
      })
      loadDashboardData()
    } catch (error: any) {
      toast({
        title: "Failed to Save Settings",
        description: error?.message || "Could not persist settings.",
        variant: "destructive",
      })
    } finally {
      setIsSavingSettings(false)
    }
  }

  const activeLeavesToday = leaveApplications.filter(
    (l) => l.status === "approved" && l.startDate <= today && l.endDate >= today,
  )
  const todaySummary = computeDayAttendanceSummary({
    users,
    isoDate: today,
    attendanceRecords: todayAttendance,
    approvedLeaves: activeLeavesToday,
    shiftRosters,
  })

  const presentRecords = todayAttendance
  const absentUsers = todaySummary.absentUsers
  const totalEmployees = todaySummary.totalStaff
  const presentCount = todaySummary.presentCount
  const onLeaveCount = todaySummary.leaveCount
  const absentCount = todaySummary.absentCount
  const offOrHolidayCount = todaySummary.offDutyCount + todaySummary.publicHolidayOffCount
  const attendanceRate = todaySummary.attendanceRate

  const userName = profile?.name || "Administrator"
  const userEmail = profile?.email || ""
  const missingDeptHeadsCount = analyzeDepartmentCoverage(users).filter((c) => !c.hasSupervisor).length

  const handleSyncLiveGps = async () => {
    if (!profile) return
    setIsSyncingGps(true)
    try {
      const res = await syncLiveOperationalGpsData(profile)
      await loadDashboardData()
      toast({
        title: "Live Accra West GPS Data Ready",
        description: `Synced ${res.attendanceSynced} live shifts (${res.fieldRoutesSynced} multi-stop field routes) and ${res.workOrdersSynced} Accra West work orders to today.`,
      })
    } catch (error) {
      toast({
        title: "GPS Sync Failed",
        description: error instanceof Error ? error.message : "Could not sync live GPS records.",
        variant: "destructive",
      })
    } finally {
      setIsSyncingGps(false)
    }
  }

  const liveOverviewMapPins = useMemo<OsmMapPin[]>(() => {
    const pins: OsmMapPin[] = []
    const fieldSource =
      todayAttendance.length > 0
        ? todayAttendance
        : allAttendance.filter((r) => typeof r.latitude === "number" || typeof r.checkOutLatitude === "number").slice(0, 20)

    for (const r of fieldSource) {
      const hasEnd = typeof r.checkOutLatitude === "number" && typeof r.checkOutLongitude === "number"
      const hasStart = typeof r.latitude === "number" && typeof r.longitude === "number"
      if (!hasEnd && !hasStart) continue
      const lat = hasEnd ? (r.checkOutLatitude as number) : (r.latitude as number)
      const lng = hasEnd ? (r.checkOutLongitude as number) : (r.longitude as number)
      const isField =
        r.dutyMode === "field_work" ||
        r.dutyMode === "emergency_callout" ||
        r.status === "field_work" ||
        r.status === "emergency" ||
        r.clockOutMethod === "field"

      pins.push({
        id: `adm-att-${r.id}`,
        lat,
        lng,
        title: r.userName,
        subtitle: `${r.department} · ${hasEnd ? r.checkOutLocation || r.location || "Field Site" : r.location || "Avenor HQ"}`,
        detail:
          r.dutyMode === "emergency_callout"
            ? "Emergency Call-Out"
            : isField
              ? "Active Field Operations"
              : "Avenor HQ Office Shift",
        timestamp: `${r.date} · In ${new Date(r.checkIn).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
        badgeText: r.approvalStatus === "pending" ? "Pending GPS Review" : isField ? "Field Shift" : "Office Shift",
        variant:
          r.dutyMode === "emergency_callout" || r.approvalStatus === "pending"
            ? "emergency"
            : isField
              ? "active"
              : "start",
        onSelect: () => setActiveTab("field-gps"),
      })
    }

    for (const wo of workOrders) {
      if (wo.status === "cancelled") continue
      const hasComp =
        wo.status === "completed" &&
        typeof wo.completionLatitude === "number" &&
        typeof wo.completionLongitude === "number"
      const hasSite = typeof wo.latitude === "number" && typeof wo.longitude === "number"
      if (!hasComp && !hasSite) continue
      const lat = hasComp ? (wo.completionLatitude as number) : (wo.latitude as number)
      const lng = hasComp ? (wo.completionLongitude as number) : (wo.longitude as number)

      pins.push({
        id: `adm-wo-${wo.id}`,
        lat,
        lng,
        title: `${wo.ticketNumber} · ${wo.title}`,
        subtitle: `${wo.location} · ${wo.assignedToName}`,
        detail: `${wo.department} · ${wo.status.replace("_", " ").toUpperCase()}`,
        badgeText: wo.status === "completed" ? "Completed Ticket" : "Work Order",
        variant: wo.status === "completed" ? "start" : wo.priority === "critical" || wo.priority === "high" ? "emergency" : "workorder",
        onSelect: () => setActiveTab("work-orders"),
      })
    }

    return pins
  }, [todayAttendance, allAttendance, workOrders])

  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    {
      id: "field-gps",
      label: pendingCalloutsCount > 0 ? `Field GPS Map (${pendingCalloutsCount})` : "Field GPS Map",
      icon: Compass,
    },
    { id: "analytics", label: "Analytics", icon: BarChart },
    {
      id: "work-orders",
      label: openWorkOrdersCount > 0 ? `Work Orders (${openWorkOrdersCount})` : "Work Orders",
      icon: Wrench,
    },
    {
      id: "safety",
      label: flaggedSafetyCount > 0 ? `HSE Safety (${flaggedSafetyCount})` : "HSE Safety",
      icon: HardHat,
    },
    {
      id: "claims",
      label: pendingClaimsCount > 0 ? `Expense Claims (${pendingClaimsCount})` : "Expense Claims",
      icon: Receipt,
    },
    {
      id: "it-requests",
      label: pendingITRequestsCount > 0 ? `IT Requests (${pendingITRequestsCount})` : "IT Requests",
      icon: Laptop,
    },
    {
      id: "audit",
      label: openAuditExceptionsCount > 0 ? `Audit Exceptions (${openAuditExceptionsCount})` : "Audit Exceptions",
      icon: FileWarning,
    },
    {
      id: "requisitions",
      label: pendingRequisitionsCount > 0 ? `Requisitions (${pendingRequisitionsCount})` : "Requisitions",
      icon: ClipboardList,
    },
    { id: "roster", label: "Shift Roster", icon: CalendarRange },
    { id: "users", label: "Users", icon: Users },
    { id: "add-user", label: "Add User", icon: UserPlus },
    {
      id: "department-seed",
      label: missingDeptHeadsCount > 0 ? `Dept Setup (${missingDeptHeadsCount})` : "Dept Coverage & Seed",
      icon: Sparkles,
    },
    { id: "bulletins", label: "Security Tips (CISO)", icon: Shield },
    {
      id: "issues",
      label: openIssuesCount > 0 ? `Issues (${openIssuesCount})` : "Issues & Audit Log",
      icon: AlertTriangle,
    },
    { id: "profile", label: "My Profile", icon: UserIcon },
    { id: "settings", label: "Settings", icon: Settings },
  ]

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r hidden md:flex flex-col">
        <div className="p-6 border-b">
          <div className="flex items-center space-x-3">
            <Avatar className="h-10 w-10 bg-steel-blue text-white">
              <AvatarFallback className="bg-steel-blue text-white">
                {userName
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="font-semibold text-sm truncate">{userName}</p>
              <p className="text-xs text-muted-foreground truncate">{userEmail}</p>
              <Badge variant="outline" className="mt-1 text-[10px] bg-blue-50 text-steel-blue border-steel-blue/30">
                System Administrator
              </Badge>
            </div>
          </div>
          <div className="mt-3 rounded-md bg-slate-50 border px-2.5 py-2 text-[11px] text-slate-600 space-y-0.5 leading-snug">
            <p><strong className="text-navy">Operational Head:</strong> Director, Corporate Services &amp; Tech</p>
            <p><strong className="text-emerald-700">Security Audit:</strong> Independent CISO Office</p>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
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

        <div className="p-4 border-t">
          <Button variant="outline" className="w-full justify-start text-red-600 hover:text-red-700" onClick={handleSignOut}>
            <LogOut className="mr-2 h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b px-6 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-steel-blue">
              {navItems.find((i) => i.id === activeTab)?.label || "Admin Dashboard"}
            </h1>
            <p className="text-sm text-muted-foreground">Live workforce management and cryptographic attendance records</p>
          </div>
          <div className="flex items-center space-x-3">
            <Button variant="outline" size="sm" onClick={loadDashboardData} disabled={isRefreshing}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <NotificationsPanel />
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
          {activeTab === "dashboard" && (
            <>
              {pendingCalloutsCount > 0 && (
                <Alert className="border-amber-200 bg-amber-50">
                  <MapPin className="h-4 w-4 text-amber-600" />
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-amber-900">
                    <span>
                      {pendingCalloutsCount === 1
                        ? "1 completed field clock-out is awaiting supervisor end-of-day GPS review."
                        : `${pendingCalloutsCount} completed field clock-outs are awaiting supervisor end-of-day GPS review.`}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="bg-white"
                        onClick={() => setActiveTab("field-gps")}
                      >
                        <MapIcon className="h-3.5 w-3.5 mr-1.5 text-steel-blue" />
                        Open Field GPS Map
                      </Button>
                      {onSwitchView && (
                        <Button variant="outline" size="sm" onClick={() => onSwitchView("supervisor")}>
                          Inspect in Supervisor View
                        </Button>
                      )}
                    </div>
                  </AlertDescription>
                </Alert>
              )}

              {missingDeptHeadsCount > 0 && (
                <Alert className="border-blue-200 bg-blue-50/70">
                  <Sparkles className="h-4 w-4 text-steel-blue" />
                  <AlertDescription className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-navy">
                    <span>
                      {missingDeptHeadsCount} of 15 ECG department{missingDeptHeadsCount === 1 ? " is" : "s are"} missing a
                      Department Head / Supervisor. Seed missing leaders, gender-balanced teams, and departmental mockup data in one click.
                    </span>
                    <Button
                      size="sm"
                      className="bg-steel-blue hover:bg-steel-blue/90 text-white shrink-0"
                      onClick={() => setActiveTab("department-seed")}
                    >
                      Open Dept Coverage &amp; Seed
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              {openIssuesCount > 0 && (
                <Alert className="border-amber-200 bg-amber-50">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <AlertDescription className="flex items-center justify-between text-amber-800">
                    <span>
                      There {openIssuesCount === 1 ? "is 1 system or escalated issue" : `are ${openIssuesCount} system/escalated issues`} awaiting System Admin review.
                    </span>
                    <Button variant="outline" size="sm" onClick={() => setActiveTab("issues")}>
                      View System Queue
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              {/* Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setActiveTab("users")}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Total Staff</CardTitle>
                    <Users className="h-4 w-4 text-steel-blue" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{totalEmployees}</div>
                    <p className="text-xs text-muted-foreground">Registered in database</p>
                  </CardContent>
                </Card>

                <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setShowEmployeeList("present")}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Present Today</CardTitle>
                    <UserCheck className="h-4 w-4 text-green-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-green-600">{presentCount}</div>
                    <p className="text-xs text-muted-foreground">
                      {attendanceRate}% of {todaySummary.expectedCount} expected on duty
                    </p>
                  </CardContent>
                </Card>

                <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setShowEmployeeList("absent")}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Absent (Expected)</CardTitle>
                    <UserX className="h-4 w-4 text-red-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-red-600">{absentCount}</div>
                    <p className="text-xs text-muted-foreground">
                      {offOrHolidayCount > 0
                        ? `${offOrHolidayCount} off-duty (${todaySummary.holidayName ? `PH: ${todaySummary.holidayName}` : todaySummary.isWeekend ? "Weekend" : "Roster OFF"})`
                        : "Click to view list"}
                    </p>
                  </CardContent>
                </Card>

                <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setShowEmployeeList("leave")}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">On Approved Leave</CardTitle>
                    <Calendar className="h-4 w-4 text-amber-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-amber-600">{onLeaveCount}</div>
                    <p className="text-xs text-muted-foreground">Active leave today</p>
                  </CardContent>
                </Card>
              </div>

              <BlockchainLedgerCard />

              {/* Live Accra West OpenStreetMap Operations Overview */}
              <Card className="border-steel-blue/25">
                <CardHeader className="pb-3">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div>
                      <CardTitle className="text-base text-navy flex items-center gap-2">
                        <MapIcon className="h-5 w-5 text-steel-blue" />
                        Accra West Live Field &amp; Work Order Map (OpenStreetMap)
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5">
                        Live GPS pins across ECG Accra West ({liveOverviewMapPins.length} active pins around the 500m
                        Avenor HQ geofence). Click any pin to inspect field shift routes or work orders.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isSyncingGps || users.length === 0}
                        onClick={() => void handleSyncLiveGps()}
                        className="border-steel-blue/40 text-navy hover:bg-blue-50"
                      >
                        {isSyncingGps ? (
                          <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 mr-1.5 text-steel-blue" />
                        )}
                        {isSyncingGps ? "Syncing Live GPS..." : "Sync Live GPS Data to Today"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                        onClick={() => setActiveTab("field-gps")}
                      >
                        <Compass className="h-3.5 w-3.5 mr-1.5" />
                        Inspect Shift Routes
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  <OsmMapView
                    pins={liveOverviewMapPins}
                    showHqGeofence={true}
                    height={300}
                    emptyMessage="No live GPS shifts or work orders found yet. Click 'Sync Live GPS Data to Today' above to populate live Accra West pins."
                  />
                </CardContent>
              </Card>

              {/* Charts and Activity */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="lg:col-span-2">
                  <CardHeader>
                    <CardTitle>Attendance Overview</CardTitle>
                    <CardDescription>Live attendance summary computed from database records</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <AttendanceChart />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Clock className="h-5 w-5 text-steel-blue" />
                      Recent Audit Activity
                    </CardTitle>
                    <CardDescription>Live system audit trail</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4 max-h-[340px] overflow-y-auto pr-1">
                      {recentActivities.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-8">No audit activity recorded yet.</p>
                      ) : (
                        recentActivities.map((activity) => (
                          <div key={activity.id} className="border-b pb-3 last:border-0">
                            <div className="flex items-center justify-between gap-2">
                              <Badge variant="outline" className="text-xs">
                                {activity.eventType}
                              </Badge>
                              <span className="text-[11px] text-muted-foreground">
                                {new Date(activity.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <p className="text-sm mt-1">{activity.description}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {activity.userName} ({activity.userRole})
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            </>
          )}

          {activeTab === "field-gps" && (
            <SupervisorFieldInspector readOnly={true} onReviewed={loadDashboardData} />
          )}
          {activeTab === "analytics" && <AnalyticsDashboard />}
          {activeTab === "work-orders" && (
            <WorkOrdersPanel mode="admin" teamMembers={users} onChanged={loadDashboardData} />
          )}
          {activeTab === "safety" && <SafetyChecklistsPanel mode="admin" onChanged={loadDashboardData} />}
          {activeTab === "claims" && <ExpenseClaimsPanel mode="admin" onChanged={loadDashboardData} />}
          {activeTab === "it-requests" && <ITRequestsPanel mode="admin" onChanged={loadDashboardData} />}
          {activeTab === "audit" && <AuditExceptionsPanel mode="admin" onChanged={loadDashboardData} />}
          {activeTab === "requisitions" && <OfficeRequisitionsPanel mode="admin" onChanged={loadDashboardData} />}
          {activeTab === "roster" && (
            <ShiftRosterPanel mode="admin" teamMembers={users} onChanged={loadDashboardData} />
          )}
          {activeTab === "users" && <UsersList />}
          {activeTab === "add-user" && <AddUserForm />}
          {activeTab === "department-seed" && <DepartmentSeederPanel onSeeded={loadDashboardData} />}
          {activeTab === "bulletins" && <ManageBulletins />}
          {activeTab === "issues" && (
            <IssuesList
              mode="admin"
              headerAction={<ReportIssueForm onSubmitted={loadDashboardData} />}
              onChanged={loadDashboardData}
            />
          )}
          {activeTab === "profile" && (
            <div className="space-y-6">
              <TimeTracking employeeRole="admin" onAttendanceChange={loadDashboardData} />
              <div className="rounded-md border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-navy flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>
                  As System Administrator, your leave requests and operational escalations route to the{" "}
                  <strong>Director of Corporate Services &amp; Technology</strong>, while security incidents route to the{" "}
                  <strong>Independent CISO Office</strong>.
                </span>
                <ReportIssueForm onSubmitted={loadDashboardData} />
              </div>
              <LeaveForm />
              <UserProfile />
              <AttendanceHistory />
            </div>
          )}

          {activeTab === "settings" && (
            <div className="space-y-6 max-w-4xl">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Clock className="h-5 w-5 text-steel-blue" />
                    Work Schedule & Attendance Rules
                  </CardTitle>
                  <CardDescription>Configure standard work hours and grace periods</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="workStartTime">Work Start Time</Label>
                      <Input
                        id="workStartTime"
                        type="time"
                        value={settings.workStartTime}
                        onChange={(e) => setSettings({ ...settings, workStartTime: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="workEndTime">Work End Time (Overtime starts after this)</Label>
                      <Input
                        id="workEndTime"
                        type="time"
                        value={settings.workEndTime}
                        onChange={(e) => setSettings({ ...settings, workEndTime: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="breakStartTime">Designated Break Start</Label>
                      <Input
                        id="breakStartTime"
                        type="time"
                        value={settings.breakStartTime}
                        onChange={(e) => setSettings({ ...settings, breakStartTime: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="breakEndTime">Designated Break End (Auto-deducted if unlogged)</Label>
                      <Input
                        id="breakEndTime"
                        type="time"
                        value={settings.breakEndTime}
                        onChange={(e) => setSettings({ ...settings, breakEndTime: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="lateThreshold">Late Threshold (minutes)</Label>
                      <Input
                        id="lateThreshold"
                        type="number"
                        value={settings.lateThreshold}
                        onChange={(e) => setSettings({ ...settings, lateThreshold: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="gracePeriod">Grace Period (minutes)</Label>
                      <Input
                        id="gracePeriod"
                        type="number"
                        value={settings.gracePeriod}
                        onChange={(e) => setSettings({ ...settings, gracePeriod: e.target.value })}
                      />
                    </div>
                  </div>
                  <Separator />
                  <div className="flex items-center justify-between">
                    <div>
                      <Label>Auto Clock-Out</Label>
                      <p className="text-xs text-muted-foreground">Automatically close open attendance shifts at day end</p>
                    </div>
                    <Switch
                      checked={settings.autoClockOut}
                      onCheckedChange={(checked) => setSettings({ ...settings, autoClockOut: checked })}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <Label>Require Supervisor Approval for Emergency Call-Outs</Label>
                      <p className="text-xs text-muted-foreground">
                        Queue after-hours and outage dispatch logs for supervisor review (optional step)
                      </p>
                    </div>
                    <Switch
                      checked={settings.requireEmergencyApproval}
                      onCheckedChange={(checked) => setSettings({ ...settings, requireEmergencyApproval: checked })}
                    />
                  </div>
                </CardContent>
              </Card>

              <BlockchainLedgerCard />

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Shield className="h-5 w-5 text-steel-blue" />
                    Integrity & Security Configuration
                  </CardTitle>
                  <CardDescription>Configure cryptographic verification and retention policies</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label>Cryptographic Record Hashing</Label>
                      <p className="text-xs text-muted-foreground">Compute SHA-256 tamper-evident hashes on attendance records</p>
                    </div>
                    <Switch
                      checked={settings.blockchainSync}
                      onCheckedChange={(checked) => setSettings({ ...settings, blockchainSync: checked })}
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Target Network</Label>
                      <Select
                        value={settings.blockchainNetwork}
                        onValueChange={(value) => setSettings({ ...settings, blockchainNetwork: value })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="sepolia">Ethereum Sepolia Testnet</SelectItem>
                          <SelectItem value="mainnet">Ethereum Mainnet</SelectItem>
                          <SelectItem value="polygon">Polygon PoS</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Data Retention (days)</Label>
                      <Input
                        type="number"
                        value={settings.dataRetention}
                        onChange={(e) => setSettings({ ...settings, dataRetention: e.target.value })}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Database className="h-5 w-5 text-steel-blue" />
                    Organization Profile
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Company Name</Label>
                      <Input
                        value={settings.companyName}
                        onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Admin Contact Email</Label>
                      <Input
                        type="email"
                        value={settings.companyEmail}
                        onChange={(e) => setSettings({ ...settings, companyEmail: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Office Address</Label>
                    <Input
                      value={settings.companyAddress}
                      onChange={(e) => setSettings({ ...settings, companyAddress: e.target.value })}
                    />
                  </div>
                  <Button
                    onClick={handleSaveSettings}
                    disabled={isSavingSettings}
                    className="bg-steel-blue hover:bg-steel-blue/90"
                  >
                    <Save className="mr-2 h-4 w-4" />
                    {isSavingSettings ? "Saving..." : "Save System Settings"}
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}
        </main>
      </div>

      {/* Employee Attendance Status Dialog */}
      <Dialog open={showEmployeeList !== null} onOpenChange={(open) => !open && setShowEmployeeList(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {showEmployeeList === "present"
                ? "Present Employees Today"
                : showEmployeeList === "absent"
                  ? "Staff Not Clocked In Today"
                  : "Employees on Approved Leave Today"}
            </DialogTitle>
            <DialogDescription>Live records for {today}</DialogDescription>
          </DialogHeader>

          <div className="max-h-[60vh] overflow-y-auto">
            {showEmployeeList === "present" && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Duty &amp; Location</TableHead>
                    <TableHead>Clock In</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Integrity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {presentRecords.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-muted-foreground py-6">
                        No employees have clocked in today yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    presentRecords.map((record) => (
                      <TableRow key={record.id}>
                        <TableCell className="font-medium">{record.userName}</TableCell>
                        <TableCell>{record.department}</TableCell>
                        <TableCell className="text-xs">
                          <div className="space-y-0.5">
                            <span className="font-medium text-navy">
                              {record.dutyMode === "field_work"
                                ? "Field Work"
                                : record.dutyMode === "emergency_callout"
                                  ? "Emergency Call-Out"
                                  : "Office"}
                            </span>
                            {(record.location || typeof record.latitude === "number") && (
                              <div className="flex items-center gap-1 text-muted-foreground">
                                <MapPin className="h-3 w-3 shrink-0" />
                                <span>{record.location || "GPS"}</span>
                                {typeof record.latitude === "number" && typeof record.longitude === "number" && (
                                  <a
                                    href={getOsmExternalUrl(record.latitude, record.longitude)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono text-[10px] text-steel-blue hover:underline inline-flex items-center gap-0.5"
                                  >
                                    ({record.latitude.toFixed(4)}, {record.longitude.toFixed(4)})
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                )}
                              </div>
                            )}
                            {record.clockOutMethod === "field" && (
                              <Badge className="bg-sky-100 text-sky-900 text-[10px]">Field Clock-Out</Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>{new Date(record.checkIn).toLocaleTimeString()}</TableCell>
                        <TableCell>
                          <Badge
                            className={
                              record.status === "field_work"
                                ? "bg-sky-100 text-sky-900"
                                : record.status === "emergency"
                                  ? "bg-amber-100 text-amber-900"
                                  : "bg-green-100 text-green-800"
                            }
                          >
                            {record.status === "field_work"
                              ? "Field Work"
                              : record.status === "emergency"
                                ? "Emergency"
                                : record.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {record.txHash ? (
                            <a
                              href={`https://sepolia.etherscan.io/tx/${record.txHash}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                            >
                              Sepolia Anchored
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <Badge variant="outline" className="text-xs">
                              {record.verified ? "SHA-256 Verified" : "Pending"}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}

            {showEmployeeList === "absent" && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Role</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {absentUsers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground py-6">
                        All registered staff are either clocked in or on approved leave.
                      </TableCell>
                    </TableRow>
                  ) : (
                    absentUsers.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="font-medium">{u.name}</TableCell>
                        <TableCell>{u.email}</TableCell>
                        <TableCell>{u.department}</TableCell>
                        <TableCell className="capitalize">{u.role}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}

            {showEmployeeList === "leave" && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Leave Type</TableHead>
                    <TableHead>Period</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activeLeavesToday.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground py-6">
                        No employees are on approved leave today.
                      </TableCell>
                    </TableRow>
                  ) : (
                    activeLeavesToday.map((leave) => (
                      <TableRow key={leave.id}>
                        <TableCell className="font-medium">{leave.userName}</TableCell>
                        <TableCell>{leave.department}</TableCell>
                        <TableCell>{leave.leaveType}</TableCell>
                        <TableCell>
                          {leave.startDate} to {leave.endDate}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
