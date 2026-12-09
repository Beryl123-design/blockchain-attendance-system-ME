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
} from "lucide-react"
import { TimeTracking } from "@/components/time-tracking"
import { AttendanceHistory } from "@/components/attendance-history"
import { RecentShiftsStrip } from "@/components/recent-shifts-strip"
import { LeaveManagement } from "@/components/leave-management"
import { SupervisorFieldInspector } from "@/components/supervisor-field-inspector"
import { AttendanceReport } from "@/components/attendance-report"
import { UserProfile } from "@/components/user-profile"
import { ReportIssueForm } from "@/components/report-issue-form"
import { NotificationsPanel } from "@/components/notifications-panel"
import { CybersecurityAwareness } from "@/components/cybersecurity-awareness"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { useAuth } from "@/components/auth-provider"
import {
  getUsers,
  getAttendanceRecords,
  getAuditLogs,
  getSettings,
  saveSettings,
  createAuditLog,
  type AppUser,
  type AttendanceRecord,
  type AuditLogRecord,
} from "@/lib/api-client"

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

export function SupervisorDashboard() {
  const router = useRouter()
  const { profile, signOutUser, setSelectedUserDetail } = useAuth()
  const [activeTab, setActiveTab] = useState("dashboard")
  const [teamMembers, setTeamMembers] = useState<AppUser[]>([])
  const [todayTeamAttendance, setTodayTeamAttendance] = useState<AttendanceRecord[]>([])
  const [myAttendanceRecords, setMyAttendanceRecords] = useState<AttendanceRecord[]>([])
  const [pendingCalloutsCount, setPendingCalloutsCount] = useState(0)
  const [recentActivities, setRecentActivities] = useState<AuditLogRecord[]>([])
  const [settings, setSettings] = useState<SupervisorSettings>(DEFAULT_SUPERVISOR_SETTINGS)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isSavingSettings, setIsSavingSettings] = useState(false)

  const today = new Date().toISOString().split("T")[0]

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsRefreshing(true)
    try {
      const [allUsers, attRes, allAttRes, logs, savedSettings] = await Promise.all([
        getUsers(profile),
        getAttendanceRecords({ allUsers: true, date: today }),
        getAttendanceRecords({ allUsers: true }),
        getAuditLogs({ allUsers: true, max: 15 }),
        getSettings<SupervisorSettings>(`user_${profile.uid}`, DEFAULT_SUPERVISOR_SETTINGS),
      ])

      const otherUsers = allUsers.filter((u) => u.uid !== profile.uid && u.id !== profile.id)
      const sameDept = profile.department
        ? otherUsers.filter((u) => u.department.toLowerCase() === profile.department.toLowerCase())
        : []
      setTeamMembers(sameDept.length > 0 ? sameDept : otherUsers)
      setTodayTeamAttendance(attRes.records)
      setMyAttendanceRecords(
        allAttRes.records.filter((r) => r.userId === profile.uid || r.userId === profile.id),
      )
      setPendingCalloutsCount(
        allAttRes.records.filter(
          (r) =>
            (Boolean(r.checkOut) || r.status === "out") &&
            r.approvalStatus === "pending" &&
            (!profile.department || r.department.toLowerCase() === profile.department.toLowerCase()),
        ).length,
      )
      setRecentActivities(logs)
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
    loadData()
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
    router.replace("/")
  }

  const handleViewMemberDetails = (member: AppUser) => {
    setSelectedUserDetail(member)
    router.push(`/user-details?id=${encodeURIComponent(member.id)}`)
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

  const userName = profile?.name || "Supervisor"
  const userEmail = profile?.email || ""
  const userDepartment = profile?.department || "General"

  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "team", label: "My Team", icon: Users },
    { id: "callouts", label: pendingCalloutsCount > 0 ? `Field GPS Inspector (${pendingCalloutsCount})` : "Field GPS Inspector", icon: Compass },
    { id: "history", label: "Attendance History", icon: History },
    { id: "leave", label: "Leave Approvals", icon: Calendar },
    { id: "reports", label: "Reports", icon: FileText },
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
              {navItems.find((i) => i.id === activeTab)?.label || "Supervisor Dashboard"}
            </h1>
            <p className="text-sm text-muted-foreground">Department oversight and team attendance verification</p>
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
              {pendingCalloutsCount > 0 && (
                <Alert className="border-amber-200 bg-amber-50">
                  <MapPin className="h-4 w-4 text-amber-600" />
                  <AlertDescription className="flex items-center justify-between text-amber-900">
                    <span>
                      {pendingCalloutsCount === 1
                        ? "1 completed field clock-out is ready for end-of-day GPS and timeframe review."
                        : `${pendingCalloutsCount} completed field clock-outs are ready for end-of-day GPS and timeframe review.`}
                    </span>
                    <Button variant="outline" size="sm" onClick={() => setActiveTab("callouts")}>
                      Open Field Inspector
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Team Size</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{teamMembers.length}</div>
                    <p className="text-xs text-muted-foreground">Assigned staff members</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Present Today</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-green-600">{presentTeamCount}</div>
                    <p className="text-xs text-muted-foreground">
                      {teamMembers.length > 0 ? Math.round((presentTeamCount / teamMembers.length) * 100) : 0}% team attendance
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Department</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-steel-blue">{userDepartment}</div>
                    <p className="text-xs text-muted-foreground">Active supervision unit</p>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2">
                  <TimeTracking employeeRole="supervisor" onAttendanceChange={loadData} />
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Recent Team Activity</CardTitle>
                    <CardDescription>Live audit entries</CardDescription>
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

              <RecentShiftsStrip
                records={myAttendanceRecords}
                onViewFullHistory={() => setActiveTab("history")}
              />
            </>
          )}

          {activeTab === "team" && (
            <Card>
              <CardHeader>
                <CardTitle>Team Directory & Today&apos;s Status</CardTitle>
                <CardDescription>Live status for team members on {today}</CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Department</TableHead>
                      <TableHead>Today&apos;s Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {teamMembers.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                          No other team members registered yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      teamMembers.map((member) => {
                        const rec = attendanceByUserId.get(member.uid) || attendanceByUserId.get(member.id)
                        return (
                          <TableRow key={member.id}>
                            <TableCell className="font-medium">{member.name}</TableCell>
                            <TableCell>{member.email}</TableCell>
                            <TableCell>{member.department}</TableCell>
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
            <SupervisorFieldInspector departmentFilter={userDepartment} onReviewed={() => void loadData()} />
          )}
          {activeTab === "history" && <AttendanceHistory />}
          {activeTab === "leave" && <LeaveManagement userRole="supervisor" department={userDepartment} />}
          {activeTab === "reports" && <AttendanceReport />}
          {activeTab === "issues" && <ReportIssueForm />}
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
