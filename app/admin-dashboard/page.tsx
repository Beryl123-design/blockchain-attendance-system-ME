"use client"

import { useState, useEffect } from "react"
import {
  Calendar,
  CheckSquare,
  ClipboardList,
  FileText,
  Home,
  MessageSquare,
  Users,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { UsersList } from "@/components/users-list"
import { AttendanceReport } from "@/components/attendance-report"
import { LeaveManagement } from "@/components/leave-management"
import { IssuesList } from "@/components/issues-list"
import { ManageBulletins } from "@/components/manage-bulletins"
import { AttendanceGraph } from "@/components/attendance-graph"
import { ProtectedRoute } from "@/components/protected-route"
import { Permission } from "@/lib/rbac"
import { getUsers, getAttendanceRecords, getLeaveApplications, getIssues } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

export default function AdminDashboardPage() {
  const { profile } = useAuth()
  const [activeTab, setActiveTab] = useState("dashboard")
  const [stats, setStats] = useState({ totalUsers: 0, presentToday: 0, onLeave: 0, openIssues: 0 })

  useEffect(() => {
    if (!profile) return
    const today = new Date().toISOString().split("T")[0]
    void Promise.all([
      getUsers(profile),
      getAttendanceRecords({ allUsers: true, date: today }),
      getLeaveApplications({ allUsers: true }),
      getIssues({ allUsers: true }),
    ])
      .then(([users, attRes, leaveRes, issueRes]) => {
        setStats({
          totalUsers: users.length,
          presentToday: new Set(attRes.records.map((r) => r.userId)).size,
          onLeave: leaveRes.applications.filter((l) => l.status === "approved").length,
          openIssues: issueRes.issues.filter((i) => i.status === "pending" || i.status === "in-progress").length,
        })
      })
      .catch(() => {})
  }, [profile])

  return (
    <ProtectedRoute requiredPermission={Permission.MANAGE_USERS}>
      <div className="flex min-h-screen flex-col">
        <div className="flex flex-1">
          <aside className="hidden w-64 flex-col bg-gray-800 text-white md:flex">
            <div className="flex h-14 items-center border-b border-gray-700 px-4">
              <h2 className="text-lg font-semibold">Admin Dashboard</h2>
            </div>
            <nav className="flex-1 overflow-auto py-4">
              <div className="px-4 py-2 space-y-1">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-400">Main</h3>
                <Button variant={activeTab === "dashboard" ? "secondary" : "ghost"} className="w-full justify-start" onClick={() => setActiveTab("dashboard")}>
                  <Home className="mr-2 h-4 w-4" />
                  Dashboard
                </Button>
                <Button variant={activeTab === "users" ? "secondary" : "ghost"} className="w-full justify-start" onClick={() => setActiveTab("users")}>
                  <Users className="mr-2 h-4 w-4" />
                  Users
                </Button>
                <Button variant={activeTab === "attendance" ? "secondary" : "ghost"} className="w-full justify-start" onClick={() => setActiveTab("attendance")}>
                  <Calendar className="mr-2 h-4 w-4" />
                  Attendance
                </Button>
              </div>
              <div className="px-4 py-2 space-y-1">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-400">Management</h3>
                <Button variant={activeTab === "leave" ? "secondary" : "ghost"} className="w-full justify-start" onClick={() => setActiveTab("leave")}>
                  <FileText className="mr-2 h-4 w-4" />
                  Leave Management
                </Button>
                <Button variant={activeTab === "issues" ? "secondary" : "ghost"} className="w-full justify-start" onClick={() => setActiveTab("issues")}>
                  <MessageSquare className="mr-2 h-4 w-4" />
                  Issues
                </Button>
                <Button variant={activeTab === "bulletins" ? "secondary" : "ghost"} className="w-full justify-start" onClick={() => setActiveTab("bulletins")}>
                  <ClipboardList className="mr-2 h-4 w-4" />
                  Security Tips
                </Button>
              </div>
            </nav>
          </aside>

          <main className="flex-1 overflow-auto">
            <div className="flex h-14 items-center border-b px-4">
              <h1 className="text-lg font-semibold">
                {activeTab === "dashboard" && "Dashboard"}
                {activeTab === "users" && "Users Management"}
                {activeTab === "attendance" && "Attendance Reports"}
                {activeTab === "leave" && "Leave Management"}
                {activeTab === "issues" && "Issues List"}
                {activeTab === "bulletins" && "Security Tips"}
              </h1>
            </div>

            <div className="p-4">
              {activeTab === "dashboard" && (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-sm font-medium">Total Employees</CardTitle>
                      <Users className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">{stats.totalUsers}</div>
                      <p className="text-xs text-muted-foreground">Registered in database</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-sm font-medium">Present Today</CardTitle>
                      <CheckSquare className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">{stats.presentToday}</div>
                      <p className="text-xs text-muted-foreground">Checked in today</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-sm font-medium">Approved Leaves</CardTitle>
                      <Calendar className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">{stats.onLeave}</div>
                      <p className="text-xs text-muted-foreground">Active leave approvals</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-sm font-medium">Open Issues</CardTitle>
                      <MessageSquare className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">{stats.openIssues}</div>
                      <p className="text-xs text-muted-foreground">Pending or in progress</p>
                    </CardContent>
                  </Card>

                  <Card className="col-span-full">
                    <CardHeader>
                      <CardTitle>Weekly Attendance</CardTitle>
                      <CardDescription>Attendance trends</CardDescription>
                    </CardHeader>
                    <CardContent className="h-80">
                      <AttendanceGraph />
                    </CardContent>
                  </Card>
                </div>
              )}

              {activeTab === "users" && <UsersList />}
              {activeTab === "attendance" && <AttendanceReport />}
              {activeTab === "leave" && <LeaveManagement userRole="hr" />}
              {activeTab === "issues" && <IssuesList />}
              {activeTab === "bulletins" && <ManageBulletins />}
            </div>
          </main>
        </div>
      </div>
    </ProtectedRoute>
  )
}
