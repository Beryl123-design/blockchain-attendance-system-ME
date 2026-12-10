"use client"

import { useState, useEffect } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts"
import { Calendar, Clock, Users, TrendingUp, AlertTriangle, BarChart2 } from "lucide-react"
import {
  getAttendanceRecords,
  getLeaveApplications,
  getUsers,
  type AppUser,
  type AttendanceRecord,
  type LeaveApplication,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { departmentsMatch, normalizeDepartmentName } from "@/lib/departments"

export function AnalyticsDashboard() {
  const { profile } = useAuth()
  const [timeRange, setTimeRange] = useState("all")
  const [department, setDepartment] = useState("all")
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([])
  const [leaveApplications, setLeaveApplications] = useState<LeaveApplication[]>([])

  useEffect(() => {
    void Promise.all([
      getAttendanceRecords({ allUsers: true }),
      getLeaveApplications({ allUsers: true }),
      getUsers(profile).catch(() => [] as AppUser[]),
    ])
      .then(([attRes, leaveRes, usersList]) => {
        const userDeptById = new Map<string, string>()
        for (const u of usersList) {
          const dept = normalizeDepartmentName(u.department)
          if (dept) {
            userDeptById.set(u.uid, dept)
            userDeptById.set(u.id, dept)
          }
        }
        setAttendanceRecords(
          attRes.records.map((rec) => {
            const liveDept = userDeptById.get(rec.userId) || normalizeDepartmentName(rec.department) || rec.department
            return liveDept !== rec.department ? { ...rec, department: liveDept } : rec
          }),
        )
        setLeaveApplications(
          leaveRes.applications.map((app) => {
            const liveDept = userDeptById.get(app.userId) || normalizeDepartmentName(app.department) || app.department
            return liveDept !== app.department ? { ...app, department: liveDept } : app
          }),
        )
      })
      .catch((error) => console.error("Failed to fetch analytics data:", error))
  }, [profile])

  const departments = Array.from(
    new Set(attendanceRecords.map((r) => normalizeDepartmentName(r.department) || r.department).filter(Boolean)),
  )

  const filteredRecords = attendanceRecords.filter((record) => {
    if (department !== "all" && !departmentsMatch(record.department, department)) {
      return false
    }
    const recordDate = new Date(record.date + "T00:00:00")
    const now = new Date()
    if (timeRange === "day") {
      return record.date === now.toISOString().split("T")[0]
    }
    if (timeRange === "week") {
      const oneWeekAgo = new Date()
      oneWeekAgo.setDate(oneWeekAgo.getDate() - 7)
      return recordDate >= oneWeekAgo
    }
    if (timeRange === "month") {
      const oneMonthAgo = new Date()
      oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1)
      return recordDate >= oneMonthAgo
    }
    return true
  })

  const completedRecords = filteredRecords.filter((r) => Boolean(r.checkOut) || r.status === "out")
  const inProgressRecords = filteredRecords.filter((r) => !r.checkOut && r.status !== "out")
  const overtimeRecords = filteredRecords.filter((r) => r.overtime > 0)

  const averageBreakTime = filteredRecords.length
    ? Math.round(filteredRecords.reduce((sum, r) => sum + (r.totalBreakTime || 0), 0) / filteredRecords.length / 60)
    : 0

  const averageWorkHours = (() => {
    const valid = completedRecords.filter((r) => r.checkIn && r.checkOut)
    if (!valid.length) return 0
    const totalSec = valid.reduce((sum, r) => {
      const diff = (new Date(r.checkOut!).getTime() - new Date(r.checkIn).getTime()) / 1000
      return sum + Math.max(0, diff - (r.totalBreakTime || 0))
    }, 0)
    return Math.round((totalSec / valid.length / 3600) * 10) / 10
  })()

  // Department aggregation from live records
  const deptMap = new Map<string, { name: string; present: number; late: number; absent: number; onLeave: number }>()
  filteredRecords.forEach((r) => {
    const dept = r.department || "General"
    const entry = deptMap.get(dept) || { name: dept, present: 0, late: 0, absent: 0, onLeave: 0 }
    if (r.status === "late") entry.late += 1
    else if (r.status === "absent") entry.absent += 1
    else entry.present += 1
    deptMap.set(dept, entry)
  })
  leaveApplications
    .filter((l) => l.status === "approved")
    .forEach((l) => {
      const dept = l.department || "General"
      const entry = deptMap.get(dept) || { name: dept, present: 0, late: 0, absent: 0, onLeave: 0 }
      entry.onLeave += 1
      deptMap.set(dept, entry)
    })
  const departmentData = Array.from(deptMap.values())

  // Weekly trend aggregation
  const dayOrder = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  const trendMap = new Map(dayOrder.map((d) => [d, { date: d, onTime: 0, late: 0, absent: 0 }]))
  filteredRecords.forEach((r) => {
    const dayKey = dayNames[new Date(r.date + "T00:00:00").getDay()] || "Mon"
    const entry = trendMap.get(dayKey)
    if (!entry) return
    if (r.status === "late") entry.late += 1
    else if (r.status === "absent") entry.absent += 1
    else entry.onTime += 1
  })
  const trendData = Array.from(trendMap.values())

  // Break distribution from live records
  const buckets = [
    { name: "0-15 min", value: 0, color: "#4682B4" },
    { name: "15-30 min", value: 0, color: "#6495ED" },
    { name: "30-45 min", value: 0, color: "#1E90FF" },
    { name: "45-60 min", value: 0, color: "#87CEEB" },
    { name: "60+ min", value: 0, color: "#B0E0E6" },
  ]
  filteredRecords.forEach((r) => {
    const mins = (r.totalBreakTime || 0) / 60
    if (mins <= 15) buckets[0].value += 1
    else if (mins <= 30) buckets[1].value += 1
    else if (mins <= 45) buckets[2].value += 1
    else if (mins <= 60) buckets[3].value += 1
    else buckets[4].value += 1
  })
  const breakTimeData = buckets.filter((b) => b.value > 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <h2 className="text-2xl font-bold text-navy">Attendance Analytics</h2>
        <div className="flex flex-col sm:flex-row gap-2">
          <Select value={timeRange} onValueChange={setTimeRange}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Select time range" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="day">Today</SelectItem>
              <SelectItem value="week">This Week</SelectItem>
              <SelectItem value="month">This Month</SelectItem>
              <SelectItem value="all">All Time</SelectItem>
            </SelectContent>
          </Select>

          <Select value={department} onValueChange={setDepartment}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Select department" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Departments</SelectItem>
              {departments.map((dept) => (
                <SelectItem key={dept} value={dept}>
                  {dept}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="border-steel-blue">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-navy">Total Check-ins</CardTitle>
            <Users className="h-4 w-4 text-steel-blue" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-navy">{filteredRecords.length}</div>
            <p className="text-xs text-muted-foreground">
              {completedRecords.length} completed, {inProgressRecords.length} in progress
            </p>
          </CardContent>
        </Card>

        <Card className="border-steel-blue">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-navy">Avg. Work Hours</CardTitle>
            <Clock className="h-4 w-4 text-steel-blue" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-navy">{averageWorkHours}h</div>
            <p className="text-xs text-muted-foreground">Per completed shift</p>
          </CardContent>
        </Card>

        <Card className="border-steel-blue">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-navy">Avg. Break Time</CardTitle>
            <Calendar className="h-4 w-4 text-steel-blue" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-navy">{averageBreakTime} min</div>
            <p className="text-xs text-muted-foreground">Per attendance record</p>
          </CardContent>
        </Card>

        <Card className="border-steel-blue">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-navy">Overtime Records</CardTitle>
            <TrendingUp className="h-4 w-4 text-steel-blue" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-navy">{overtimeRecords.length}</div>
            <p className="text-xs text-muted-foreground">
              {Math.round((overtimeRecords.length / Math.max(filteredRecords.length, 1)) * 100)}% of total records
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="attendance" className="space-y-4">
        <TabsList>
          <TabsTrigger value="attendance" className="data-[state=active]:bg-steel-blue data-[state=active]:text-white">
            <BarChart2 className="mr-2 h-4 w-4" />
            Attendance by Department
          </TabsTrigger>
          <TabsTrigger value="trends" className="data-[state=active]:bg-steel-blue data-[state=active]:text-white">
            <TrendingUp className="mr-2 h-4 w-4" />
            Attendance Trends
          </TabsTrigger>
          <TabsTrigger value="breaks" className="data-[state=active]:bg-steel-blue data-[state=active]:text-white">
            <AlertTriangle className="mr-2 h-4 w-4" />
            Break Time Analysis
          </TabsTrigger>
        </TabsList>

        <TabsContent value="attendance">
          <Card className="border-steel-blue">
            <CardHeader>
              <CardTitle className="text-navy">Attendance by Department</CardTitle>
              <CardDescription>Aggregated from live database records</CardDescription>
            </CardHeader>
            <CardContent className="pl-2">
              {departmentData.length > 0 ? (
                <ResponsiveContainer width="100%" height={350}>
                  <BarChart data={departmentData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" />
                    <YAxis />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="present" stackId="a" fill="#4682B4" name="Present" />
                    <Bar dataKey="late" stackId="a" fill="#FFA500" name="Late" />
                    <Bar dataKey="absent" stackId="a" fill="#DC3545" name="Absent" />
                    <Bar dataKey="onLeave" stackId="a" fill="#6C757D" name="On Leave" />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[250px] flex items-center justify-center text-muted-foreground">
                  No department attendance records available yet.
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="trends">
          <Card className="border-steel-blue">
            <CardHeader>
              <CardTitle className="text-navy">Weekly Attendance Trends</CardTitle>
              <CardDescription>Attendance distribution by day of week</CardDescription>
            </CardHeader>
            <CardContent className="pl-2">
              <ResponsiveContainer width="100%" height={350}>
                <LineChart data={trendData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="onTime" stroke="#4682B4" name="Present" strokeWidth={2} />
                  <Line type="monotone" dataKey="late" stroke="#FFA500" name="Late" strokeWidth={2} />
                  <Line type="monotone" dataKey="absent" stroke="#DC3545" name="Absent" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="breaks">
          <Card className="border-steel-blue">
            <CardHeader>
              <CardTitle className="text-navy">Break Time Distribution</CardTitle>
              <CardDescription>Distribution across recorded shifts</CardDescription>
            </CardHeader>
            <CardContent>
              {breakTimeData.length > 0 ? (
                <div className="flex flex-col items-center justify-center md:flex-row">
                  <ResponsiveContainer width={300} height={300}>
                    <PieChart>
                      <Pie
                        data={breakTimeData}
                        cx="50%"
                        cy="50%"
                        labelLine={false}
                        outerRadius={100}
                        fill="#8884d8"
                        dataKey="value"
                        label={({ name, percent }) => `${name} ${((percent ?? 0) * 100).toFixed(0)}%`}
                      >
                        {breakTimeData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-[220px] flex items-center justify-center text-muted-foreground">
                  No break records available yet.
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
