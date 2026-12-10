"use client"

import { useState, useEffect, useCallback } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { toast } from "@/components/ui/use-toast"
import {
  LayoutDashboard,
  Users,
  Calendar,
  FileText,
  Settings,
  LogOut,
  History,
  UserIcon,
  AlertTriangle,
  RefreshCw,
  Eye,
  Save,
  MapPin,
  Compass,
  CheckCircle2,
  XCircle,
  Briefcase,
  Zap,
  Clock,
} from "lucide-react"
import { TimeTracking } from "@/components/time-tracking"
import { AttendanceHistory } from "@/components/attendance-history"
import { RecentShiftsStrip } from "@/components/recent-shifts-strip"
import { LeaveManagement } from "@/components/leave-management"
import { SupervisorFieldInspector } from "@/components/supervisor-field-inspector"
import { AttendanceReport } from "@/components/attendance-report"
import { UserProfile } from "@/components/user-profile"
import { ReportIssueForm } from "@/components/report-issue-form"
import { IssuesList } from "@/components/issues-list"
import { NotificationsPanel } from "@/components/notifications-panel"
import { CybersecurityAwareness } from "@/components/cybersecurity-awareness"
import { useAuth } from "@/components/auth-provider"
import {
  getUsers,
  getAttendanceRecords,
  reviewAttendanceApproval,
  getAuditLogs,
  getSettings,
  saveSettings,
  createAuditLog,
  isExpressMode,
  type AppUser,
  type AttendanceRecord,
  type AuditLogRecord,
} from "@/lib/api-client"
import { departmentsMatch, isUnassignedDepartment, normalizeDepartmentName } from "@/lib/departments"

interface SupervisorSettings {
  emailNotifications: boolean
  teamAlerts: boolean
  leaveNotifications: boolean
}

const DEFAULT_SUPERVISOR_SETTINGS: SupervisorSettings = {
  emailNotifications: true,
  teamAlerts: true,
  leaveNotifications: true,
}

function formatShiftTime(iso: string | null | undefined): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

export function SupervisorDashboard() {
  const router = useRouter()
  const { profile, signOutUser, setSelectedUserDetail } = useAuth()
  const [activeTab, setActiveTab] = useState("dashboard")
  const [selectedInspectorShiftId, setSelectedInspectorShiftId] = useState<string | null>(null)
  const [teamMembers, setTeamMembers] = useState<AppUser[]>([])
  const [todayTeamAttendance, setTodayTeamAttendance] = useState<AttendanceRecord[]>([])
  const [myAttendanceRecords, setMyAttendanceRecords] = useState<AttendanceRecord[]>([])
  const [pendingFieldShifts, setPendingFieldShifts] = useState<AttendanceRecord[]>([])
  const [recentActivities, setRecentActivities] = useState<AuditLogRecord[]>([])
  const [settings, setSettings] = useState<SupervisorSettings>(DEFAULT_SUPERVISOR_SETTINGS)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const [quickReviewId, setQuickReviewId] = useState<string | null>(null)

  const today = new Date().toISOString().split("T")[0]

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsRefreshing(true)
    try {
      const [allUsers, attRes, allAttRes, logs, savedSettings] = await Promise.all([
        getUsers(profile),
        getAttendanceRecords({ allUsers: true, date: today }),
        getAttendanceRecords({ allUsers: true }),
        getAuditLogs({ allUsers: true, max: 40 }),
        getSettings<SupervisorSettings>(`user_${profile.uid}`, DEFAULT_SUPERVISOR_SETTINGS),
      ])

      const userById = new Map<string, AppUser>()
      for (const u of allUsers) {
        userById.set(u.uid, u)
        userById.set(u.id, u)
      }

      const supervisorDept = normalizeDepartmentName(profile.department)

      // Strict departmental RBAC: a supervisor only manages non-admin, non-HR employees in their own department.
      // Never fall back to users in other departments or system admins.
      const deptTeam = allUsers.filter((u) => {
        if (u.uid === profile.uid || u.id === profile.id) return false
        if (u.role !== "employee") return false
        return departmentsMatch(u.department, supervisorDept)
      })

      const teamIdSet = new Set<string>()
      const teamEmailSet = new Set<string>()
      for (const member of deptTeam) {
        teamIdSet.add(member.uid)
        teamIdSet.add(member.id)
        teamEmailSet.add(member.email.toLowerCase())
      }

      setTeamMembers(deptTeam)
      setTodayTeamAttendance(attRes.records.filter((r) => teamIdSet.has(r.userId)))
      setMyAttendanceRecords(
        allAttRes.records.filter((r) => r.userId === profile.uid || r.userId === profile.id),
      )

      // Pending field shifts eligible for this supervisor to inspect & approve/dismiss:
      // staff in supervisor's department (using current profile dept) OR unassigned ("General") employees,
      // strictly excluding self, Admins, HR, and employees assigned to other departments.
      const pendingShifts = allAttRes.records
        .filter((r) => {
          if (!(Boolean(r.checkOut) || r.status === "out")) return false
          if (r.approvalStatus !== "pending") return false
          if (r.userId === profile.uid || r.userId === profile.id) return false
          const member = userById.get(r.userId)
          if (member && (member.role === "admin" || member.role === "hr")) return false

          const effectiveDept = normalizeDepartmentName(member?.department || r.department)
          const isSameDept = departmentsMatch(effectiveDept, supervisorDept)
          const isUnassignedGeneral = isUnassignedDepartment(effectiveDept)
          return isSameDept || isUnassignedGeneral
        })
        .map((r) => {
          const member = userById.get(r.userId)
          const liveDept = normalizeDepartmentName(member?.department || r.department) || r.department
          return liveDept !== r.department ? { ...r, department: liveDept } : r
        })
      setPendingFieldShifts(pendingShifts)

      // Strict departmental RBAC on Recent Team Activity:
      // Show only activities from this department's team members or the supervisor's own operational actions.
      const myEmail = profile.email.toLowerCase()
      const scopedLogs = logs.filter((log) => {
        const logEmail = (log.userEmail || "").toLowerCase()
        if (teamIdSet.has(log.userId) || (logEmail && teamEmailSet.has(logEmail))) {
          return true
        }
        if (log.userId === profile.uid || log.userId === profile.id || (logEmail && logEmail === myEmail)) {
          return true
        }
        return false
      })
      setRecentActivities(scopedLogs.slice(0, 15))
      setSettings(savedSettings)
    } catch (error) {
      console.error("Failed to load supervisor dashboard data:", error)
      toast({
        title: "Sync Error",
        description: "Unable to load live team metrics.",
        variant: "destructive",
      })
    } finally {
      setIsRefreshing(false)
    }
  }, [profile, today])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleSignOut = async () => {
    if (profile) {
      await createAuditLog({
        eventType: "Logout",
        description: `${profile.name} signed out of the supervisor portal`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})
    }
    await signOutUser()
    if (isExpressMode()) {
      router.replace("/")
    } else if (typeof window !== "undefined") {
      window.location.replace("/")
    }
  }

  const handleViewMemberDetails = (member: AppUser) => {
    setSelectedUserDetail(member)
    router.push(`/user-details?id=${encodeURIComponent(member.id)}`)
  }

  const handleOpenInInspector = (recordId: string) => {
    setSelectedInspectorShiftId(recordId)
    setActiveTab("callouts")
  }

  const handleQuickFieldDecision = async (record: AttendanceRecord, decision: "approved" | "rejected") => {
    if (!profile) return
    setQuickReviewId(record.id)
    try {
      const categoryLabel =
        record.dutyMode === "emergency_callout" || record.status === "emergency"
          ? "Emergency Call-Out"
          : "Field Work"
      const comment =
        decision === "approved"
          ? "Approved from Supervisor Dashboard"
          : "Dismissed / rejected from Supervisor Dashboard"

      await reviewAttendanceApproval(record.id, decision, comment, profile.name)
      await createAuditLog({
        eventType: `${categoryLabel} Inspection`,
        description: `${profile.name} ${decision} ${categoryLabel.toLowerCase()} shift for ${record.userName} (${record.date})`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: decision === "approved" ? "Field Shift Approved" : "Field Shift Dismissed",
        description: `${record.userName}'s field shift on ${record.date} has been marked ${decision}.`,
      })
      await loadData()
    } catch (error) {
      toast({
        title: "Review Failed",
        description: error instanceof Error ? error.message : "Could not update shift approval status.",
        variant: "destructive",
      })
    } finally {
      setQuickReviewId(null)
    }
  }

  const handleSaveSettings = async () => {
    if (!profile) return
    setIsSavingSettings(true)
    try {
      await saveSettings(`user_${profile.uid}`, "user", settings)
      await createAuditLog({
        eventType: "Settings Updated",
        description: `${profile.name} updated supervisor preferences`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      })
      toast({
        title: "Settings Saved",
        description: "Your supervisor preferences have been updated.",
      })
    } catch (error: any) {
      toast({
        title: "Failed to Save",
        description: error?.message || "Could not save preferences.",
        variant: "destructive",
      })
    } finally {
      setIsSavingSettings(false)
    }
  }

  const attendanceByUserId = new Map<string, AttendanceRecord>()
  todayTeamAttendance.forEach((rec) => {
    attendanceByUserId.set(rec.userId, rec)
  })

  const presentTeamCount = teamMembers.filter(
    (m) => attendanceByUserId.has(m.uid) || attendanceByUserId.has(m.id),
  ).length

  const pendingCalloutsCount = pendingFieldShifts.length
  const reportAllowedUserIds = [
    ...teamMembers.flatMap((m) => [m.uid, m.id]),
    ...(profile ? [profile.uid, profile.id] : []),
  ]

  const userName = profile?.name || "Supervisor"
  const userEmail = profile?.email || ""
  const userDepartment = normalizeDepartmentName(profile?.department) || "Engineering"

  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "team", label: "My Team", icon: Users },
    {
      id: "callouts",
      label: pendingCalloutsCount > 0 ? `Field GPS Inspector (${pendingCalloutsCount})` : "Field GPS Inspector",
      icon: Compass,
    },
    { id: "leave", label: "Leave Approvals", icon: Calendar },
    { id: "reports", label: "Department Reports", icon: FileText },
    { id: "issues", label: "Team Issues", icon: AlertTriangle },
    { id: "history", label: "My Attendance", icon: History },
    { id: "profile", label: "Profile", icon: UserIcon },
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
              <Badge variant="outline" className="mt-1 text-[10px] bg-blue-50 text-steel-blue">
                Supervisor · {userDepartment}
              </Badge>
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
                <Icon className="mr-2 h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Button>
            )
          })}
        </nav>

        <div className="p-4 border-t">
          <Button
            variant="outline"
            className="w-full justify-start text-red-600 hover:text-red-700"
            onClick={handleSignOut}
          >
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
              {navItems.find((i) => i.id === activeTab)?.label || "Supervisor Dashboard"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {userDepartment} oversight and team attendance verification
            </p>
          </div>
          <div className="flex items-center space-x-3">
            <Button variant="outline" size="sm" onClick={loadData} disabled={isRefreshing}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <NotificationsPanel
              onNavigate={(category) => {
                if (category === "field") setActiveTab("callouts")
                else if (category === "leave") setActiveTab("leave")
                else setActiveTab("issues")
              }}
            />
            <Button variant="ghost" size="sm" className="md:hidden text-red-600" onClick={handleSignOut}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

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
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Team Size</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{teamMembers.length}</div>
                    <p className="text-xs text-muted-foreground">{userDepartment} employees</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Present Today</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-green-600">{presentTeamCount}</div>
                    <p className="text-xs text-muted-foreground">
                      {teamMembers.length > 0 ? Math.round((presentTeamCount / teamMembers.length) * 100) : 0}% team
                      attendance
                    </p>
                  </CardContent>
                </Card>

                <Card
                  className="cursor-pointer transition-colors hover:border-amber-300"
                  onClick={() => setActiveTab("callouts")}
                >
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Pending Field Reviews</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className={`text-2xl font-bold ${pendingCalloutsCount > 0 ? "text-amber-600" : "text-navy"}`}>
                      {pendingCalloutsCount}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {pendingCalloutsCount > 0 ? "Awaiting GPS & timeframe sign-off" : "All field shifts reviewed"}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Department</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-steel-blue truncate">{userDepartment}</div>
                    <p className="text-xs text-muted-foreground">Active supervision unit</p>
                  </CardContent>
                </Card>
              </div>

              {/* Pending Field Shift Reviews Workbench directly on Supervisor Dashboard */}
              <Card className={pendingFieldShifts.length > 0 ? "border-amber-200 bg-amber-50/30" : ""}>
                <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
                  <div>
                    <CardTitle className="text-base text-navy flex items-center gap-2">
                      <Compass className="h-4 w-4 text-steel-blue" />
                      Pending Field Shift Reviews
                      {pendingFieldShifts.length > 0 && (
                        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                          {pendingFieldShifts.length} awaiting review
                        </Badge>
                      )}
                    </CardTitle>
                    <CardDescription>
                      Inspect end-of-day field GPS clock-outs and approve or dismiss them directly
                    </CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab("callouts")}>
                    Open Full GPS Inspector
                  </Button>
                </CardHeader>
                <CardContent>
                  {pendingFieldShifts.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-3">
                      No pending field clock-outs awaiting your approval right now.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {pendingFieldShifts.map((shift) => {
                        const isEmergency = shift.dutyMode === "emergency_callout" || shift.status === "emergency"
                        const isUnassigned = !shift.department || shift.department.toLowerCase() === "general"
                        const isBusy = quickReviewId === shift.id
                        return (
                          <div
                            key={shift.id}
                            className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-lg border bg-white p-4"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-sm text-navy">{shift.userName}</span>
                                <Badge
                                  variant="outline"
                                  className={
                                    isEmergency
                                      ? "border-amber-200 bg-amber-50 text-amber-800"
                                      : "border-sky-200 bg-sky-50 text-sky-800"
                                  }
                                >
                                  {isEmergency ? (
                                    <Zap className="mr-1 h-3 w-3" />
                                  ) : (
                                    <Briefcase className="mr-1 h-3 w-3" />
                                  )}
                                  {isEmergency ? "Emergency Call-Out" : "Field Work"}
                                </Badge>
                                <Badge variant="outline" className="text-[11px]">
                                  {isUnassigned ? "General (Unassigned)" : shift.department}
                                </Badge>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3.5 w-3.5 text-steel-blue" />
                                  {shift.date} · {formatShiftTime(shift.checkIn)} → {formatShiftTime(shift.checkOut)}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3.5 w-3.5 text-steel-blue" />
                                  {shift.checkOutLocation || shift.location || "Field Site"}
                                  {typeof shift.checkOutLatitude === "number" &&
                                    typeof shift.checkOutLongitude === "number" && (
                                      <span className="font-mono">
                                        ({shift.checkOutLatitude.toFixed(4)}, {shift.checkOutLongitude.toFixed(4)})
                                      </span>
                                    )}
                                </span>
                              </div>
                              {shift.faultNote && (
                                <p className="text-xs text-slate-600 truncate">Note: {shift.faultNote}</p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => handleOpenInInspector(shift.id)}
                              >
                                <Compass className="mr-1.5 h-3.5 w-3.5" />
                                Inspect GPS
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                                disabled={isBusy}
                                onClick={() => void handleQuickFieldDecision(shift, "approved")}
                              >
                                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                                Approve
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="border-red-300 text-red-700 hover:bg-red-50"
                                disabled={isBusy}
                                onClick={() => void handleQuickFieldDecision(shift, "rejected")}
                              >
                                <XCircle className="mr-1.5 h-3.5 w-3.5" />
                                Dismiss
                              </Button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2">
                  <TimeTracking employeeRole="supervisor" onAttendanceChange={loadData} />
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Recent Team Activity</CardTitle>
                    <CardDescription>{userDepartment} department activity</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3 max-h-[340px] overflow-y-auto">
                      {recentActivities.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-6">
                          No recent {userDepartment} activity recorded yet.
                        </p>
                      ) : (
                        recentActivities.map((act) => (
                          <div key={act.id} className="border-b pb-2.5 last:border-0">
                            <div className="flex items-center justify-between">
                              <Badge variant="outline" className="text-xs">
                                {act.eventType}
                              </Badge>
                              <span className="text-[11px] text-muted-foreground">
                                {new Date(act.createdAt).toLocaleDateString()}
                              </span>
                            </div>
                            <p className="text-sm mt-1">{act.description}</p>
                            <p className="text-xs text-muted-foreground">{act.userName}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>

              <RecentShiftsStrip
                records={myAttendanceRecords}
                onViewFullHistory={() => setActiveTab("history")}
              />
            </>
          )}

          {activeTab === "team" && (
            <Card>
              <CardHeader>
                <CardTitle>{userDepartment} Team Directory &amp; Today&apos;s Status</CardTitle>
                <CardDescription>
                  Employees assigned to {userDepartment} on {today}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Job Title</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Today&apos;s Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {teamMembers.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                          No employees are currently assigned to {userDepartment}. Ask Admin or HR to assign staff to{" "}
                          {userDepartment} in User Management.
                        </TableCell>
                      </TableRow>
                    ) : (
                      teamMembers.map((member) => {
                        const rec = attendanceByUserId.get(member.uid) || attendanceByUserId.get(member.id)
                        return (
                          <TableRow key={member.id}>
                            <TableCell className="font-medium">{member.name}</TableCell>
                            <TableCell>{member.jobTitle || "Employee"}</TableCell>
                            <TableCell>{member.email}</TableCell>
                            <TableCell>
                              {rec ? (
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge
                                      className={
                                        rec.status === "field_work" || rec.dutyMode === "field_work"
                                          ? "bg-sky-100 text-sky-900"
                                          : rec.status === "emergency" || rec.dutyMode === "emergency_callout"
                                            ? "bg-amber-100 text-amber-900"
                                            : "bg-green-100 text-green-800"
                                      }
                                    >
                                      {rec.status === "field_work"
                                        ? "Field Work"
                                        : rec.status === "emergency"
                                          ? "Emergency Call-Out"
                                          : rec.status === "out" && rec.clockOutMethod === "field"
                                            ? "Field Clock-Out"
                                            : rec.status}
                                    </Badge>
                                  </div>
                                  {(rec.location || typeof rec.latitude === "number") && (
                                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                      <MapPin className="h-3 w-3 text-steel-blue shrink-0" />
                                      <span>{rec.location || "Field"}</span>
                                      {typeof rec.latitude === "number" && typeof rec.longitude === "number" && (
                                        <span className="font-mono">
                                          ({rec.latitude.toFixed(4)}, {rec.longitude.toFixed(4)})
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <Badge variant="outline">Not Clocked In</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button variant="outline" size="sm" onClick={() => handleViewMemberDetails(member)}>
                                <Eye className="h-4 w-4 mr-1" />
                                View
                              </Button>
                            </TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {activeTab === "callouts" && (
            <SupervisorFieldInspector
              departmentFilter={userDepartment}
              initialSelectedId={selectedInspectorShiftId}
              onReviewed={() => void loadData()}
            />
          )}
          {activeTab === "history" && <AttendanceHistory />}
          {activeTab === "leave" && <LeaveManagement userRole="supervisor" department={userDepartment} />}
          {activeTab === "reports" && (
            <AttendanceReport lockedDepartment={userDepartment} allowedUserIds={reportAllowedUserIds} />
          )}
          {activeTab === "issues" && (
            <IssuesList departmentFilter={userDepartment} headerAction={<ReportIssueForm />} />
          )}
          {activeTab === "profile" && <UserProfile />}

          {activeTab === "settings" && (
            <Card className="max-w-2xl">
              <CardHeader>
                <CardTitle>Supervisor Preferences</CardTitle>
                <CardDescription>Configure team alert and notification preferences</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Email Notifications</Label>
                    <p className="text-xs text-muted-foreground">Receive summary digests via email</p>
                  </div>
                  <Switch
                    checked={settings.emailNotifications}
                    onCheckedChange={(checked) => setSettings({ ...settings, emailNotifications: checked })}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Team Attendance Alerts</Label>
                    <p className="text-xs text-muted-foreground">Highlight late or missed check-ins for your team</p>
                  </div>
                  <Switch
                    checked={settings.teamAlerts}
                    onCheckedChange={(checked) => setSettings({ ...settings, teamAlerts: checked })}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Leave Request Notifications</Label>
                    <p className="text-xs text-muted-foreground">Alert when a team member submits a leave application</p>
                  </div>
                  <Switch
                    checked={settings.leaveNotifications}
                    onCheckedChange={(checked) => setSettings({ ...settings, leaveNotifications: checked })}
                  />
                </div>
                <Button
                  onClick={handleSaveSettings}
                  disabled={isSavingSettings}
                  className="bg-steel-blue hover:bg-steel-blue/90"
                >
                  <Save className="mr-2 h-4 w-4" />
                  {isSavingSettings ? "Saving..." : "Save Preferences"}
                </Button>
              </CardContent>
            </Card>
          )}
        </main>
      </div>
      <CybersecurityAwareness />
    </div>
  )
}
