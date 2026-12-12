"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { Check, X, RefreshCw, Eye } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/use-toast"
import {
  getLeaveApplications,
  updateLeaveApplication,
  getUsers,
  createAuditLog,
  type AppUser,
  type LeaveApplication,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { departmentsMatch, formatRoleLabel, normalizeDepartmentName } from "@/lib/departments"

interface LeaveManagementProps {
  userRole: "hr" | "department_head" | "supervisor" | "director" | "md" | "admin"
  department?: string
  directorDepartments?: string[]
}

export function LeaveManagement({ userRole, department, directorDepartments }: LeaveManagementProps) {
  const { profile } = useAuth()
  const [applications, setApplications] = useState<LeaveApplication[]>([])
  const [userMetaById, setUserMetaById] = useState<Record<string, { role: AppUser["role"]; department: string }>>({})
  const [selectedApp, setSelectedApp] = useState<LeaveApplication | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [comment, setComment] = useState("")
  const [filter, setFilter] = useState("all")
  const [scopeTab, setScopeTab] = useState<"approvals" | "overview">("approvals")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const hasOverviewTab = userRole === "md" || userRole === "director"

  const loadApplications = useCallback(async () => {
    setLoading(true)
    try {
      const [res, usersList] = await Promise.all([
        getLeaveApplications({ allUsers: true }),
        getUsers(profile).catch(() => [] as AppUser[]),
      ])
      const meta: Record<string, { role: AppUser["role"]; department: string }> = {}
      for (const u of usersList) {
        const dept = normalizeDepartmentName(u.department)
        const entry = { role: u.role, department: dept }
        meta[u.uid] = entry
        meta[u.id] = entry
      }
      setUserMetaById(meta)
      setApplications(
        res.applications.map((app) => {
          const liveDept = meta[app.userId]?.department || normalizeDepartmentName(app.department) || app.department
          return liveDept !== app.department ? { ...app, department: liveDept } : app
        }),
      )
    } catch (error) {
      console.error("Failed to fetch leave requests:", error)
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    void loadApplications()
  }, [loadApplications])

  const { approvalPool, overviewPool } = useMemo(() => {
    const isSelf = (app: LeaveApplication) =>
      Boolean(profile && (app.userId === profile.uid || app.userId === profile.id))

    if (userRole === "md") {
      const isDirectReport = (app: LeaveApplication) => {
        if (isSelf(app)) return false
        const meta = userMetaById[app.userId]
        const role = meta?.role || "employee"
        const dept = meta?.department || normalizeDepartmentName(app.department)
        return (
          role === "director" ||
          role === "ciso" ||
          (role === "supervisor" && departmentsMatch(dept, "Internal Audit"))
        )
      }
      return {
        approvalPool: applications.filter(isDirectReport),
        overviewPool: applications.filter((a) => !isDirectReport(a)),
      }
    }

    if (userRole === "director") {
      const depts = directorDepartments || []
      const inDirectorate = (app: LeaveApplication) => {
        const dept = userMetaById[app.userId]?.department || normalizeDepartmentName(app.department)
        return depts.some((d) => departmentsMatch(dept, d))
      }
      const isDirectorDirectReport = (app: LeaveApplication) => {
        if (isSelf(app)) return false
        if (!inDirectorate(app)) return false
        const role = userMetaById[app.userId]?.role || "employee"
        return role === "supervisor" || role === "hr" || role === "admin"
      }
      return {
        approvalPool: applications.filter(isDirectorDirectReport),
        overviewPool: applications.filter((a) => inDirectorate(a) && !isDirectorDirectReport(a)),
      }
    }

    if (userRole === "supervisor" || userRole === "department_head") {
      return {
        approvalPool: applications.filter((app) => {
          if (isSelf(app)) return false
          if (department && !departmentsMatch(app.department, department)) return false
          const role = userMetaById[app.userId]?.role || "employee"
          // Department heads approve employees in their department; leaders route upward to Director
          return role === "employee"
        }),
        overviewPool: [] as LeaveApplication[],
      }
    }

    if (userRole === "hr") {
      return {
        approvalPool: applications.filter((app) => {
          if (isSelf(app)) return false
          const role = userMetaById[app.userId]?.role || "employee"
          return role !== "md" && role !== "ciso" && role !== "director" && role !== "admin"
        }),
        overviewPool: [] as LeaveApplication[],
      }
    }

    return {
      approvalPool: applications.filter((app) => !isSelf(app)),
      overviewPool: [] as LeaveApplication[],
    }
  }, [applications, userRole, department, directorDepartments, profile, userMetaById])

  const activePool = hasOverviewTab && scopeTab === "overview" ? overviewPool : approvalPool
  const isReadOnlyTab = hasOverviewTab && scopeTab === "overview"

  const filteredApplications = activePool.filter((app) => {
    if (filter === "all") return true
    return app.status.toLowerCase() === filter.toLowerCase()
  })

  const handleAction = async (action: "approved" | "rejected") => {
    if (!selectedApp) return
    setSaving(true)
    try {
      const res = await updateLeaveApplication(
        selectedApp.id,
        action,
        comment,
        profile?.name || (userRole === "md" ? "Managing Director" : userRole === "director" ? "Directorate Head" : userRole === "hr" ? "HR Manager" : "Department Head"),
      )
      setApplications((prev) => prev.map((app) => (app.id === selectedApp.id ? res.application : app)))
      await createAuditLog({
        eventType: "Leave Review",
        description: `${action === "approved" ? "Approved" : "Rejected"} ${selectedApp.userName}'s ${selectedApp.leaveType} request`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      toast({
        title: `Request ${action}`,
        description: `${selectedApp.userName}'s leave request has been updated.`,
      })
      setIsDialogOpen(false)
      setSelectedApp(null)
      setComment("")
    } catch (error) {
      toast({
        title: "Update Failed",
        description: error instanceof Error ? error.message : "Failed to update leave request.",
        variant: "destructive",
      })
    } finally {
      setSaving(false)
    }
  }

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case "approved":
        return <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Approved</Badge>
      case "rejected":
        return <Badge className="bg-red-100 text-red-800 hover:bg-red-100">Rejected</Badge>
      default:
        return <Badge className="bg-yellow-100 text-yellow-800 hover:bg-yellow-100">Pending</Badge>
    }
  }

  const descriptionText =
    userRole === "md"
      ? "Approve leave applications from Directorate Heads, CISO, and the Internal Audit Head"
      : userRole === "director"
        ? "Approve leave applications from Department Heads, HR Officers, and System Admin in your Directorate"
        : userRole === "hr"
          ? "Manage employee and departmental staff leave applications"
          : `Manage employee leave applications for ${department || "your"} department`

  const pendingApprovalsCount = approvalPool.filter((a) => a.status === "pending").length

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle>Leave Applications</CardTitle>
          <CardDescription>{descriptionText}</CardDescription>
        </div>
        <Button variant="outline" size="icon" onClick={() => void loadApplications()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {hasOverviewTab && (
          <div className="flex flex-wrap items-center gap-2 border-b pb-3">
            <Button
              type="button"
              size="sm"
              variant={scopeTab === "approvals" ? "default" : "outline"}
              className={scopeTab === "approvals" ? "bg-steel-blue hover:bg-steel-blue/90 text-white" : ""}
              onClick={() => setScopeTab("approvals")}
            >
              {userRole === "md" ? "Executive Direct Reports" : "Leadership Direct Reports"}
              <Badge
                variant="secondary"
                className={`ml-2 text-[11px] ${
                  scopeTab === "approvals" ? "bg-white/20 text-white" : "bg-amber-100 text-amber-900"
                }`}
              >
                {pendingApprovalsCount} pending
              </Badge>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={scopeTab === "overview" ? "default" : "outline"}
              className={scopeTab === "overview" ? "bg-steel-blue hover:bg-steel-blue/90 text-white" : ""}
              onClick={() => setScopeTab("overview")}
            >
              <Eye className="h-3.5 w-3.5 mr-1.5" />
              {userRole === "md" ? "All Staff Leaves (Read-Only)" : "Directorate Staff Leaves (Read-Only)"}
              <Badge
                variant="secondary"
                className={`ml-2 text-[11px] ${
                  scopeTab === "overview" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
                }`}
              >
                {overviewPool.length}
              </Badge>
            </Button>
          </div>
        )}

        <div>
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Filter by status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Applications</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Applicant</TableHead>
                <TableHead>Leave Type</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                    Loading leave applications...
                  </TableCell>
                </TableRow>
              ) : filteredApplications.length > 0 ? (
                filteredApplications.map((app) => {
                  const applicantRole = userMetaById[app.userId]?.role
                  return (
                    <TableRow key={app.id}>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium">{app.userName}</span>
                          {applicantRole && applicantRole !== "employee" && (
                            <Badge variant="outline" className="text-[10px] bg-blue-50 text-steel-blue">
                              {formatRoleLabel(applicantRole, app.department)}
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">{app.department}</div>
                      </TableCell>
                      <TableCell>{app.leaveType}</TableCell>
                      <TableCell>
                        {app.startDate} to {app.endDate}
                        <div className="text-xs text-muted-foreground">{app.days} days</div>
                      </TableCell>
                      <TableCell>{getStatusBadge(app.status)}</TableCell>
                      <TableCell className="text-right">
                        {!isReadOnlyTab && app.status === "pending" ? (
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 border-green-500 text-green-600 hover:bg-green-50"
                              onClick={() => {
                                setSelectedApp(app)
                                setIsDialogOpen(true)
                              }}
                            >
                              <Check className="mr-1 h-4 w-4" />
                              Review
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {isReadOnlyTab ? "Read-only" : app.reviewedBy ? `By ${app.reviewedBy}` : "—"}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                    No leave applications found
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {selectedApp && (
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Review Leave Application</DialogTitle>
                <DialogDescription>
                  {selectedApp.userName}&apos;s {selectedApp.leaveType} request ({selectedApp.department})
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="grid grid-cols-4 items-center gap-4">
                  <span className="font-medium">Duration:</span>
                  <span className="col-span-3">
                    {selectedApp.startDate} to {selectedApp.endDate} ({selectedApp.days} days)
                  </span>
                </div>
                <div className="grid grid-cols-4 items-start gap-4">
                  <span className="font-medium">Reason:</span>
                  <span className="col-span-3">{selectedApp.reason}</span>
                </div>
                <div className="grid gap-2">
                  <label className="text-sm font-medium">Comments (optional):</label>
                  <Textarea
                    placeholder="Add your comments here..."
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                  />
                </div>
              </div>
              <DialogFooter>
                <div className="flex w-full justify-between">
                  <Button
                    variant="outline"
                    disabled={saving}
                    onClick={() => void handleAction("rejected")}
                    className="border-red-500 text-red-600 hover:bg-red-50"
                  >
                    <X className="mr-2 h-4 w-4" />
                    Reject
                  </Button>
                  <Button
                    disabled={saving}
                    onClick={() => void handleAction("approved")}
                    className="bg-green-600 hover:bg-green-700"
                  >
                    <Check className="mr-2 h-4 w-4" />
                    Approve
                  </Button>
                </div>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </CardContent>
    </Card>
  )
}
