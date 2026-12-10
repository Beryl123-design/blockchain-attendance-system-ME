"use client"

import { useState, useEffect, useCallback } from "react"
import { Check, X, RefreshCw } from "lucide-react"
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
import { departmentsMatch, normalizeDepartmentName } from "@/lib/departments"

interface LeaveManagementProps {
  userRole: "hr" | "department_head" | "supervisor" | "admin"
  department?: string
}

export function LeaveManagement({ userRole, department }: LeaveManagementProps) {
  const { profile } = useAuth()
  const [applications, setApplications] = useState<LeaveApplication[]>([])
  const [selectedApp, setSelectedApp] = useState<LeaveApplication | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [comment, setComment] = useState("")
  const [filter, setFilter] = useState("all")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const loadApplications = useCallback(async () => {
    setLoading(true)
    try {
      const [res, usersList] = await Promise.all([
        getLeaveApplications({ allUsers: true }),
        getUsers(profile).catch(() => [] as AppUser[]),
      ])
      const userDeptById = new Map<string, string>()
      for (const u of usersList) {
        const dept = normalizeDepartmentName(u.department)
        if (dept) {
          userDeptById.set(u.uid, dept)
          userDeptById.set(u.id, dept)
        }
      }
      setApplications(
        res.applications.map((app) => {
          const liveDept = userDeptById.get(app.userId) || normalizeDepartmentName(app.department) || app.department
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

  const filteredApplications = applications.filter((app) => {
    if (
      (userRole === "supervisor" || userRole === "department_head") &&
      department &&
      !departmentsMatch(app.department, department)
    ) {
      return false
    }
    if (userRole === "supervisor" && profile && (app.userId === profile.uid || app.userId === profile.id)) {
      return false
    }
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
        profile?.name || (userRole === "hr" ? "HR Manager" : "Supervisor"),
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
        return <Badge className="bg-green-100 text-green-800">Approved</Badge>
      case "rejected":
        return <Badge className="bg-red-100 text-red-800">Rejected</Badge>
      default:
        return <Badge className="bg-yellow-100 text-yellow-800">Pending</Badge>
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Leave Applications</CardTitle>
          <CardDescription>
            {userRole === "hr"
              ? "Manage all employee leave applications"
              : `Manage leave applications for ${department || "your"} department`}
          </CardDescription>
        </div>
        <Button variant="outline" size="icon" onClick={() => void loadApplications()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent>
        <div className="mb-4">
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
                <TableHead>Employee</TableHead>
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
                filteredApplications.map((app) => (
                  <TableRow key={app.id}>
                    <TableCell>
                      {app.userName}
                      <div className="text-xs text-muted-foreground">{app.department}</div>
                    </TableCell>
                    <TableCell>{app.leaveType}</TableCell>
                    <TableCell>
                      {app.startDate} to {app.endDate}
                      <div className="text-xs text-muted-foreground">{app.days} days</div>
                    </TableCell>
                    <TableCell>{getStatusBadge(app.status)}</TableCell>
                    <TableCell className="text-right">
                      {app.status === "pending" && (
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
                      )}
                    </TableCell>
                  </TableRow>
                ))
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
                  {selectedApp.userName}&apos;s {selectedApp.leaveType} request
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
