"use client"

import { useState, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/use-toast"
import {
  LayoutDashboard,
  Users,
  Calendar,
  FileText,
  Settings,
  LogOut,
  UserCheck,
  Clock,
  DollarSign,
  UserPlus,
  RefreshCw,
  BarChart,
  UserIcon,
  AlertTriangle,
  CalendarRange,
  ClipboardList,
  FileWarning,
  Laptop,
} from "lucide-react"
import { UsersList } from "@/components/users-list"
import { AddUserForm } from "@/components/add-user-form"
import { LeaveManagement } from "@/components/leave-management"
import { PayrollManagement } from "@/components/payroll-management"
import { HRSettings } from "@/components/hr-settings"
import { AttendanceReport } from "@/components/attendance-report"
import { AttendanceChart } from "@/components/attendance-chart"
import { AnalyticsDashboard } from "@/components/analytics-dashboard"
import { TimeTracking } from "@/components/time-tracking"
import { AttendanceHistory } from "@/components/attendance-history"
import { UserProfile } from "@/components/user-profile"
import { IssuesList } from "@/components/issues-list"
import { NotificationsPanel } from "@/components/notifications-panel"
import { CybersecurityAwareness } from "@/components/cybersecurity-awareness"
import { OfficeRequisitionsPanel, ShiftRosterPanel } from "@/components/office-operations-panel"
import { AuditExceptionsPanel } from "@/components/audit-exceptions-panel"
import { ITRequestsPanel } from "@/components/it-requests-panel"
import { useAuth } from "@/components/auth-provider"
import {
  getUsers,
  getAttendanceRecords,
  getLeaveApplications,
  getOfficeRequisitions,
  getShiftRosters,
  getAuditExceptions,
  getAuditLogs,
  createAuditLog,
  type AppUser,
  type AttendanceRecord,
  type LeaveApplication,
  type OfficeRequisitionRecord,
  type ShiftRosterRecord,
  type AuditExceptionRecord,
  type AuditLogRecord,
} from "@/lib/api-client"
import { departmentsMatch } from "@/lib/departments"
import { computeDayAttendanceSummary } from "@/lib/shift-schedule"

export function HRDashboard() {
  const { profile, signOutUser } = useAuth()
  const [activeTab, setActiveTab] = useState("dashboard")
  const [users, setUsers] = useState<AppUser[]>([])
  const [todayAttendance, setTodayAttendance] = useState<AttendanceRecord[]>([])
  const [leaveApplications, setLeaveApplications] = useState<LeaveApplication[]>([])
  const [shiftRosters, setShiftRosters] = useState<ShiftRosterRecord[]>([])
  const [pendingRequisitionsCount, setPendingRequisitionsCount] = useState(0)
  const [openAuditFindingsCount, setOpenAuditFindingsCount] = useState(0)
  const [recentActivities, setRecentActivities] = useState<AuditLogRecord[]>([])
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [showLeaveRequestsDialog, setShowLeaveRequestsDialog] = useState(false)
  const [showAttendanceDetailsDialog, setShowAttendanceDetailsDialog] = useState(false)

  const today = new Date().toISOString().split("T")[0]

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsRefreshing(true)
    try {
      const [usersData, attendanceRes, leavesRes, requisitionsData, shiftRostersData, auditData, logsData] =
        await Promise.all([
          getUsers(profile),
          getAttendanceRecords({ allUsers: true, date: today }),
          getLeaveApplications({ allUsers: true }),
          getOfficeRequisitions({ allUsers: true }).catch(() => [] as OfficeRequisitionRecord[]),
          getShiftRosters({ allUsers: true }).catch(() => [] as ShiftRosterRecord[]),
          getAuditExceptions().catch(() => [] as AuditExceptionRecord[]),
          getAuditLogs({ allUsers: true, max: 20 }),
        ])
      setUsers(usersData)
      setTodayAttendance(attendanceRes.records)
      setLeaveApplications(leavesRes.applications)
      setShiftRosters(shiftRostersData)
      setPendingRequisitionsCount(
        requisitionsData.filter(
          (r) =>
            r.status === "pending" &&
            (r.targetUnit.toLowerCase().includes("human resources") ||
              departmentsMatch(r.department, "Human Resources")),
        ).length,
      )
      setOpenAuditFindingsCount(
        auditData.filter(
          (e) =>
            departmentsMatch(e.targetDepartment, "Human Resources") &&
            (e.status === "open" || e.status === "remediation_submitted"),
        ).length,
      )
      setRecentActivities(logsData)
    } catch (error) {
      console.error("Failed to load HR dashboard data:", error)
      toast({
        title: "Sync Error",
        description: "Could not refresh HR metrics from the database.",
        variant: "destructive",
      })
    } finally {
      setIsRefreshing(false)
    }
  }, [profile, today])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSignOut = async () => {
    if (profile) {
      await createAuditLog({
        eventType: "Logout",
        description: `${profile.name} signed out of the HR portal`,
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

  const pendingLeaves = leaveApplications.filter((l) => l.status === "pending")
  const approvedLeaves = leaveApplications.filter((l) => l.status === "approved")
  const todaySummary = computeDayAttendanceSummary({
    users,
    isoDate: today,
    attendanceRecords: todayAttendance,
    approvedLeaves,
    shiftRosters,
  })
  const presentUserIds = new Set(todayAttendance.map((r) => r.userId))
  const totalEmployees = todaySummary.totalStaff
  const presentCount = todaySummary.presentCount
  const attendanceRate = todaySummary.attendanceRate

  // Compute live department attendance breakdown
  const departmentBreakdown = Array.from(
    users.reduce((map, u) => {
      const dept = u.department || "General"
      const current = map.get(dept) || { department: dept, total: 0, present: 0 }
      current.total += 1
      if (presentUserIds.has(u.uid) || presentUserIds.has(u.id)) {
        current.present += 1
      }
      map.set(dept, current)
      return map
    }, new Map<string, { department: string; total: number; present: number }>()),
  ).map(([, value]) => ({
    ...value,
    rate: value.total > 0 ? Math.round((value.present / value.total) * 100) : 0,
  }))

  const userName = profile?.name || "HR Manager"
  const userEmail = profile?.email || ""

  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "time-tracking", label: "My Attendance", icon: Clock },
    { id: "employees", label: "Employees", icon: Users },
    { id: "add-employee", label: "Add Employee", icon: UserPlus },
    { id: "roster", label: "Shift Roster", icon: CalendarRange },
    {
      id: "requisitions",
      label: pendingRequisitionsCount > 0 ? `Requisitions (${pendingRequisitionsCount})` : "Requisitions",
      icon: ClipboardList,
    },
    { id: "leave", label: "Leave Management", icon: Calendar },
    { id: "payroll", label: "Payroll", icon: DollarSign },
    {
      id: "audit",
      label: openAuditFindingsCount > 0 ? `Audit Findings (${openAuditFindingsCount})` : "Audit Findings",
      icon: FileWarning,
    },
    { id: "it-requests", label: "IT Requests", icon: Laptop },
    { id: "reports", label: "Attendance Reports", icon: FileText },
    { id: "analytics", label: "Analytics", icon: BarChart },
    { id: "issues", label: "Issues", icon: AlertTriangle },
    { id: "profile", label: "My Profile", icon: UserIcon },
    { id: "settings", label: "HR Settings", icon: Settings },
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
              <Badge variant="outline" className="mt-1 text-[10px] bg-purple-50 text-purple-700 border-purple-200">
                {profile?.role === "supervisor" ? "HR Department Head" : "HR Officer"}
              </Badge>
            </div>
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
              {navItems.find((i) => i.id === activeTab)?.label || "HR Dashboard"}
            </h1>
            <p className="text-sm text-muted-foreground">Workforce records, payroll, and leave administration</p>
          </div>
          <div className="flex items-center space-x-3">
            <Button variant="outline" size="sm" onClick={loadData} disabled={isRefreshing}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <NotificationsPanel />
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
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setActiveTab("employees")}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Total Employees</CardTitle>
                    <Users className="h-4 w-4 text-steel-blue" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{totalEmployees}</div>
                    <p className="text-xs text-muted-foreground">Active directory profiles</p>
                  </CardContent>
                </Card>

                <Card
                  className="cursor-pointer hover:shadow-md transition-shadow"
                  onClick={() => setShowAttendanceDetailsDialog(true)}
                >
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Today&apos;s Attendance</CardTitle>
                    <UserCheck className="h-4 w-4 text-green-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-green-600">{attendanceRate}%</div>
                    <p className="text-xs text-muted-foreground">
                      {presentCount} of {todaySummary.expectedCount} expected on duty
                      {todaySummary.holidayName
                        ? ` (PH: ${todaySummary.holidayName})`
                        : todaySummary.isWeekend
                          ? " (Weekend)"
                          : ""}
                    </p>
                  </CardContent>
                </Card>

                <Card
                  className="cursor-pointer hover:shadow-md transition-shadow"
                  onClick={() => setShowLeaveRequestsDialog(true)}
                >
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Pending Leave Requests</CardTitle>
                    <Calendar className="h-4 w-4 text-amber-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-amber-600">{pendingLeaves.length}</div>
                    <p className="text-xs text-muted-foreground">Click to review pending requests</p>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="lg:col-span-2">
                  <CardHeader>
                    <CardTitle>Attendance Trends</CardTitle>
                    <CardDescription>Computed from verified attendance entries</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <AttendanceChart />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Recent HR & Staff Activity</CardTitle>
                    <CardDescription>Live audit log feed</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3 max-h-[340px] overflow-y-auto">
                      {recentActivities.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-6">No recent activities found.</p>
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
            </>
          )}

          {activeTab === "time-tracking" && (
            <div className="space-y-6">
              <TimeTracking employeeRole="hr" onAttendanceChange={loadData} />
              <AttendanceHistory />
            </div>
          )}
          {activeTab === "employees" && <UsersList />}
          {activeTab === "add-employee" && <AddUserForm />}
          {activeTab === "roster" && (
            <ShiftRosterPanel mode="hr" teamMembers={users} onChanged={loadData} />
          )}
          {activeTab === "requisitions" && (
            <OfficeRequisitionsPanel
              mode="reviewer"
              reviewerDepartment="Human Resources"
              onChanged={loadData}
            />
          )}
          {activeTab === "leave" && <LeaveManagement userRole="hr" />}
          {activeTab === "payroll" && <PayrollManagement />}
          {activeTab === "audit" && (
            <AuditExceptionsPanel mode="department" department="Human Resources" onChanged={loadData} />
          )}
          {activeTab === "it-requests" && <ITRequestsPanel mode="staff" onChanged={loadData} />}
          {activeTab === "reports" && <AttendanceReport />}
          {activeTab === "analytics" && <AnalyticsDashboard />}
          {activeTab === "issues" && <IssuesList mode="hr" onChanged={loadData} />}
          {activeTab === "profile" && <UserProfile />}
          {activeTab === "settings" && <HRSettings />}
        </main>
      </div>

      {/* Pending Leave Requests Dialog */}
      <Dialog open={showLeaveRequestsDialog} onOpenChange={setShowLeaveRequestsDialog}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Pending Leave Requests</DialogTitle>
            <DialogDescription>Open the Leave Management tab to approve or reject requests.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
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
                {pendingLeaves.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground py-6">
                      No pending leave requests.
                    </TableCell>
                  </TableRow>
                ) : (
                  pendingLeaves.map((req) => (
                    <TableRow key={req.id}>
                      <TableCell className="font-medium">{req.userName}</TableCell>
                      <TableCell>{req.department}</TableCell>
                      <TableCell>{req.leaveType}</TableCell>
                      <TableCell>
                        {req.startDate} to {req.endDate}
                      </TableCell>
                      <TableCell>{req.days}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>

      {/* Department Attendance Breakdown Dialog */}
      <Dialog open={showAttendanceDetailsDialog} onOpenChange={setShowAttendanceDetailsDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Department Attendance Breakdown ({today})</DialogTitle>
            <DialogDescription>Live check-in summary grouped by department</DialogDescription>
          </DialogHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Department</TableHead>
                <TableHead>Present</TableHead>
                <TableHead>Total Staff</TableHead>
                <TableHead>Attendance Rate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {departmentBreakdown.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground py-6">
                    No staff records available yet.
                  </TableCell>
                </TableRow>
              ) : (
                departmentBreakdown.map((dept) => (
                  <TableRow key={dept.department}>
                    <TableCell className="font-medium">{dept.department}</TableCell>
                    <TableCell>{dept.present}</TableCell>
                    <TableCell>{dept.total}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{dept.rate}%</Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>
      <CybersecurityAwareness />
    </div>
  )
}
