"use client"

import type React from "react"
import { useState, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/use-toast"
import {
  LayoutDashboard,
  Calendar,
  UserIcon,
  Settings,
  LogOut,
  AlertTriangle,
  History,
  BarChart,
  RefreshCw,
  Save,
  Send,
  Wrench,
  Receipt,
  HardHat,
  Laptop,
  ClipboardList,
  CalendarRange,
} from "lucide-react"
import { TimeTracking } from "@/components/time-tracking"
import { AttendanceHistory } from "@/components/attendance-history"
import { RecentShiftsStrip } from "@/components/recent-shifts-strip"
import { LeaveForm } from "@/components/leave-form"
import { UserProfile } from "@/components/user-profile"
import { EmployeeAnalytics } from "@/components/employee-analytics"
import { CybersecurityAwareness } from "@/components/cybersecurity-awareness"
import { NotificationsPanel } from "@/components/notifications-panel"
import { PWAInstallButton } from "@/components/pwa-install-button"
import { WorkOrdersPanel } from "@/components/work-orders-panel"
import { ExpenseClaimsPanel } from "@/components/expense-claims-panel"
import { SafetyChecklistsPanel } from "@/components/safety-checklists-panel"
import { ITRequestsPanel } from "@/components/it-requests-panel"
import { OfficeRequisitionsPanel, ShiftRosterPanel } from "@/components/office-operations-panel"
import { useAuth } from "@/components/auth-provider"
import {
  getAttendanceRecords,
  getLeaveApplications,
  getWorkOrders,
  getExpenseClaims,
  getAuditLogs,
  getSettings,
  saveSettings,
  createIssue,
  createAuditLog,
  type AttendanceRecord,
  type LeaveApplication,
  type WorkOrderRecord,
  type ExpenseClaimRecord,
  type AuditLogRecord,
} from "@/lib/api-client"
import { departmentsMatch, supportsWorkOrders } from "@/lib/departments"

interface UserSettings {
  emailNotifications: boolean
  clockInReminders: boolean
  leaveUpdates: boolean
  themePreference: string
  language: string
}

const DEFAULT_USER_SETTINGS: UserSettings = {
  emailNotifications: true,
  clockInReminders: true,
  leaveUpdates: true,
  themePreference: "system",
  language: "en",
}

export function EmployeeDashboard() {
  const { profile, signOutUser } = useAuth()
  const [activeTab, setActiveTab] = useState("dashboard")
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([])
  const [leaveApplications, setLeaveApplications] = useState<LeaveApplication[]>([])
  const [recentActivities, setRecentActivities] = useState<AuditLogRecord[]>([])
  const [openWorkOrdersCount, setOpenWorkOrdersCount] = useState(0)
  const [pendingClaimsCount, setPendingClaimsCount] = useState(0)
  const [userSettings, setUserSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS)
  const [isLoading, setIsLoading] = useState(false)
  const [isSavingSettings, setIsSavingSettings] = useState(false)

  // Issue submission state
  const [issueType, setIssueType] = useState("Attendance Discrepancy")
  const [issuePriority, setIssuePriority] = useState<"low" | "medium" | "high">("medium")
  const [issueDescription, setIssueDescription] = useState("")
  const [isSubmittingIssue, setIsSubmittingIssue] = useState(false)

  const canUseWorkOrders = supportsWorkOrders(profile?.department)
  const canUseSafetyChecklists =
    canUseWorkOrders || departmentsMatch(profile?.department, "Health, Safety & Environment (HSE)")

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsLoading(true)
    try {
      const [attRes, leaveRes, workOrders, claims, logs, savedSettings] = await Promise.all([
        getAttendanceRecords({ userId: profile.uid }),
        getLeaveApplications({ userId: profile.uid }),
        supportsWorkOrders(profile.department)
          ? getWorkOrders({ assignedToId: profile.uid }).catch(() => [] as WorkOrderRecord[])
          : Promise.resolve([] as WorkOrderRecord[]),
        getExpenseClaims({ userId: profile.uid }).catch(() => [] as ExpenseClaimRecord[]),
        getAuditLogs({ max: 15 }),
        getSettings<UserSettings>(`user_${profile.uid}`, DEFAULT_USER_SETTINGS),
      ])
      setAttendanceRecords(attRes.records)
      setLeaveApplications(leaveRes.applications)
      setOpenWorkOrdersCount(
        workOrders.filter((w) => w.status !== "completed" && w.status !== "cancelled").length,
      )
      setPendingClaimsCount(claims.filter((c) => c.status === "pending").length)
      setRecentActivities(logs)
      setUserSettings(savedSettings)
    } catch (error) {
      console.error("Failed to load employee dashboard data:", error)
    } finally {
      setIsLoading(false)
    }
  }, [profile])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSignOut = async () => {
    if (profile) {
      await createAuditLog({
        eventType: "Logout",
        description: `${profile.name} signed out`,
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
    if (!profile) return
    setIsSavingSettings(true)
    try {
      await saveSettings(`user_${profile.uid}`, "user", userSettings)
      await createAuditLog({
        eventType: "Settings Updated",
        description: `${profile.name} updated personal notification preferences`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      })
      toast({
        title: "Settings Saved",
        description: "Your preferences have been updated.",
      })
    } catch (error: any) {
      toast({
        title: "Error Saving Settings",
        description: error?.message || "Could not save your preferences.",
        variant: "destructive",
      })
    } finally {
      setIsSavingSettings(false)
    }
  }

  const handleReportIssue = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return
    if (!issueDescription.trim()) {
      toast({
        title: "Missing Description",
        description: "Please describe the issue before submitting.",
        variant: "destructive",
      })
      return
    }
    setIsSubmittingIssue(true)
    try {
      await createIssue({
        title: issueType,
        issueType,
        description: issueDescription.trim(),
        priority: issuePriority,
        reporterName: profile.name,
        department: profile.department,
      })
      await createAuditLog({
        eventType: "Issue Reported",
        description: `${profile.name} reported a ${issueType} issue`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      })
      setIssueDescription("")
      toast({
        title: "Issue Submitted",
        description: "Your issue has been logged for administrator review.",
      })
      loadData()
    } catch (error: any) {
      toast({
        title: "Submission Failed",
        description: error?.message || "Could not submit your issue.",
        variant: "destructive",
      })
    } finally {
      setIsSubmittingIssue(false)
    }
  }

  const today = new Date().toISOString().split("T")[0]
  const currentMonthPrefix = today.slice(0, 7)
  const todayRecord = attendanceRecords.find((r) => r.date === today)
  const monthlyDaysPresent = new Set(
    attendanceRecords.filter((r) => r.date.startsWith(currentMonthPrefix)).map((r) => r.date),
  ).size
  const approvedLeaveDays = leaveApplications
    .filter((l) => l.status === "approved")
    .reduce((sum, l) => sum + (Number(l.days) || 0), 0)
  const remainingLeaveBalance = Math.max(0, 21 - approvedLeaveDays)
  const pendingLeaves = leaveApplications.filter((l) => l.status === "pending").length

  const userName = profile?.name || "Employee"
  const userEmail = profile?.email || ""

  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    ...(canUseWorkOrders
      ? [
          {
            id: "work-orders",
            label: openWorkOrdersCount > 0 ? `Work Orders (${openWorkOrdersCount})` : "Work Orders",
            icon: Wrench,
          },
        ]
      : []),
    ...(canUseSafetyChecklists ? [{ id: "safety", label: "Safety & PPE", icon: HardHat }] : []),
    { id: "roster", label: "My Shift Roster", icon: CalendarRange },
    {
      id: "claims",
      label: pendingClaimsCount > 0 ? `Allowance & Claims (${pendingClaimsCount})` : "Allowance & Claims",
      icon: Receipt,
    },
    { id: "it-requests", label: "IT Requests", icon: Laptop },
    { id: "requisitions", label: "Requisitions", icon: ClipboardList },
    { id: "history", label: "Attendance History", icon: History },
    { id: "leave", label: "Leave Requests", icon: Calendar },
    { id: "analytics", label: "My Analytics", icon: BarChart },
    { id: "issues", label: "Report Issue", icon: AlertTriangle },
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
              <Badge variant="outline" className="mt-1 text-[10px]">
                {profile?.department || "General"}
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
              {navItems.find((i) => i.id === activeTab)?.label || "Employee Dashboard"}
            </h1>
            <p className="text-sm text-muted-foreground">Welcome back, {userName}</p>
          </div>
          <div className="flex items-center space-x-2 sm:space-x-3">
            <PWAInstallButton variant="header" />
            <Button variant="outline" size="sm" onClick={loadData} disabled={isLoading}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? "animate-spin" : ""}`} />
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
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Today&apos;s Status</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      {todayRecord
                        ? todayRecord.status === "out"
                          ? todayRecord.clockOutMethod === "field"
                            ? "Field Clock-Out"
                            : "Clocked Out"
                          : todayRecord.status === "field_work"
                            ? "Field Work"
                            : todayRecord.status === "emergency"
                              ? "Emergency Call-Out"
                              : todayRecord.status === "break"
                                ? "On Break"
                                : todayRecord.status === "overtime"
                                  ? "Overtime"
                                  : "Clocked In"
                        : "Not Clocked In"}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {todayRecord
                        ? todayRecord.checkOut
                          ? `Clocked out at ${new Date(todayRecord.checkOut).toLocaleTimeString()}${todayRecord.approvalStatus === "pending" ? " · Pending Approval" : ""}`
                          : `Clocked in at ${new Date(todayRecord.checkIn).toLocaleTimeString()}${todayRecord.location ? ` · ${todayRecord.location}` : ""}${todayRecord.approvalStatus === "pending" ? " · Pending Approval" : ""}`
                        : "Use Shift & Field Dispatch below to clock in"}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Days Present This Month</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-steel-blue">{monthlyDaysPresent}</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Verified records in {currentMonthPrefix}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Annual Leave Balance</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-green-600">{remainingLeaveBalance} days</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {pendingLeaves > 0 ? `${pendingLeaves} pending request(s)` : `${approvedLeaveDays} day(s) approved`}
                    </p>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2">
                  <TimeTracking employeeRole="employee" onAttendanceChange={loadData} />
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Recent Activity</CardTitle>
                    <CardDescription>Your latest recorded actions</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3 max-h-[340px] overflow-y-auto">
                      {recentActivities.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-6">No recent activity yet.</p>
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
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>

              <RecentShiftsStrip
                records={attendanceRecords}
                onViewFullHistory={() => setActiveTab("history")}
              />
            </>
          )}

          {activeTab === "work-orders" && canUseWorkOrders && (
            <WorkOrdersPanel mode="employee" department={profile?.department} onChanged={loadData} />
          )}
          {activeTab === "safety" && canUseSafetyChecklists && (
            <SafetyChecklistsPanel mode="staff" onChanged={loadData} />
          )}
          {activeTab === "roster" && <ShiftRosterPanel mode="employee" onChanged={loadData} />}
          {activeTab === "claims" && <ExpenseClaimsPanel mode="staff" onChanged={loadData} />}
          {activeTab === "it-requests" && <ITRequestsPanel mode="staff" onChanged={loadData} />}
          {activeTab === "requisitions" && <OfficeRequisitionsPanel mode="staff" onChanged={loadData} />}
          {activeTab === "history" && <AttendanceHistory />}
          {activeTab === "leave" && <LeaveForm />}
          {activeTab === "analytics" && <EmployeeAnalytics />}
          {activeTab === "profile" && <UserProfile />}

          {activeTab === "issues" && (
            <Card className="max-w-2xl">
              <CardHeader>
                <CardTitle>Report an Issue</CardTitle>
                <CardDescription>Submit attendance, technical, or workplace issues directly to administrators</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleReportIssue} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Issue Category</Label>
                      <Select value={issueType} onValueChange={setIssueType}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Attendance Discrepancy">Attendance Discrepancy</SelectItem>
                          <SelectItem value="System / Technical">System / Technical</SelectItem>
                          <SelectItem value="Payroll Inquiry">Payroll Inquiry</SelectItem>
                          <SelectItem value="Leave Request Issue">Leave Request Issue</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Priority</Label>
                      <Select value={issuePriority} onValueChange={(v) => setIssuePriority(v as "low" | "medium" | "high")}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="low">Low</SelectItem>
                          <SelectItem value="medium">Medium</SelectItem>
                          <SelectItem value="high">High</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="issueDesc">Description</Label>
                    <Textarea
                      id="issueDesc"
                      rows={5}
                      placeholder="Provide details including dates, times, or error messages..."
                      value={issueDescription}
                      onChange={(e) => setIssueDescription(e.target.value)}
                      required
                    />
                  </div>
                  <Button type="submit" disabled={isSubmittingIssue} className="bg-steel-blue hover:bg-steel-blue/90">
                    <Send className="mr-2 h-4 w-4" />
                    {isSubmittingIssue ? "Submitting..." : "Submit Issue"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          {activeTab === "settings" && (
            <Card className="max-w-2xl">
              <CardHeader>
                <CardTitle>Personal Preferences</CardTitle>
                <CardDescription>Manage your notification and display settings</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Email Notifications</Label>
                    <p className="text-xs text-muted-foreground">Receive updates for leave decisions and shift approvals</p>
                  </div>
                  <Switch
                    checked={userSettings.emailNotifications}
                    onCheckedChange={(checked) => setUserSettings({ ...userSettings, emailNotifications: checked })}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Clock-In Reminders</Label>
                    <p className="text-xs text-muted-foreground">Show reminders at the start and end of your shift</p>
                  </div>
                  <Switch
                    checked={userSettings.clockInReminders}
                    onCheckedChange={(checked) => setUserSettings({ ...userSettings, clockInReminders: checked })}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Leave Status Alerts</Label>
                    <p className="text-xs text-muted-foreground">Notify when leave requests are approved or declined</p>
                  </div>
                  <Switch
                    checked={userSettings.leaveUpdates}
                    onCheckedChange={(checked) => setUserSettings({ ...userSettings, leaveUpdates: checked })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="prefLanguage">Language</Label>
                  <Input id="prefLanguage" value={userSettings.language} onChange={(e) => setUserSettings({ ...userSettings, language: e.target.value })} />
                </div>
                <Button onClick={handleSaveSettings} disabled={isSavingSettings} className="bg-steel-blue hover:bg-steel-blue/90">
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
