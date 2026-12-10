"use client"

import type React from "react"
import { useState, useEffect, useCallback } from "react"
import { AlertCircle, CheckCircle, Clock, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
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
import { toast } from "@/components/ui/use-toast"
import { getIssues, updateIssue, getUsers, createAuditLog, type AppUser, type IssueRecord } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { departmentsMatch, normalizeDepartmentName } from "@/lib/departments"

interface IssuesListProps {
  departmentFilter?: string
  headerAction?: React.ReactNode
}

export function IssuesList({ departmentFilter, headerAction }: IssuesListProps = {}) {
  const { profile } = useAuth()
  const [issues, setIssues] = useState<IssueRecord[]>([])
  const [selectedIssue, setSelectedIssue] = useState<IssueRecord | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [statusFilter, setStatusFilter] = useState("all")
  const [notes, setNotes] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const loadIssues = useCallback(async () => {
    setLoading(true)
    try {
      const [res, usersList] = await Promise.all([
        getIssues({ allUsers: true }),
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
      setIssues(
        res.issues.map((iss) => {
          const liveDept = userDeptById.get(iss.reporterId) || normalizeDepartmentName(iss.department) || iss.department
          return liveDept !== iss.department ? { ...iss, department: liveDept } : iss
        }),
      )
    } catch (error) {
      console.error("Failed to fetch issues:", error)
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    void loadIssues()
  }, [loadIssues])

  const scopedIssues = departmentFilter
    ? issues.filter((issue) => departmentsMatch(issue.department, departmentFilter))
    : issues

  const filteredIssues = scopedIssues.filter((issue) => {
    if (statusFilter === "all") return true
    return issue.status.toLowerCase() === statusFilter.toLowerCase()
  })

  const handleViewIssue = (issue: IssueRecord) => {
    setSelectedIssue(issue)
    setNotes(issue.notes || "")
    setIsDialogOpen(true)
  }

  const handleStatusChange = async (status: IssueRecord["status"]) => {
    if (!selectedIssue) return
    setSaving(true)
    try {
      const res = await updateIssue(selectedIssue.id, { status, notes })
      setIssues((prev) => prev.map((item) => (item.id === selectedIssue.id ? res.issue : item)))
      await createAuditLog({
        eventType: "Issue Management",
        description: `Marked issue "${selectedIssue.title}" from ${selectedIssue.reporterName} as ${status}`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})
      toast({
        title: "Issue Updated",
        description: `Issue marked as ${status}.`,
      })
      setIsDialogOpen(false)
    } catch (error) {
      toast({
        title: "Update Failed",
        description: error instanceof Error ? error.message : "Could not update issue.",
        variant: "destructive",
      })
    } finally {
      setSaving(false)
    }
  }

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case "solved":
      case "closed":
        return (
          <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
            <CheckCircle className="mr-1 h-3 w-3" />
            Solved
          </Badge>
        )
      case "in-progress":
        return (
          <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
            <Clock className="mr-1 h-3 w-3" />
            In Progress
          </Badge>
        )
      default:
        return (
          <Badge className="bg-yellow-100 text-yellow-800 hover:bg-yellow-100">
            <AlertCircle className="mr-1 h-3 w-3" />
            Pending
          </Badge>
        )
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle>{departmentFilter ? `${departmentFilter} Issues` : "Attendance Issues"}</CardTitle>
          <CardDescription>
            {departmentFilter
              ? `Track and resolve attendance issues reported in ${departmentFilter}`
              : "Manage and resolve reported attendance system issues"}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {headerAction}
          <Button variant="outline" size="icon" onClick={() => void loadIssues()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Filter by status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Issues</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="in-progress">In Progress</SelectItem>
              <SelectItem value="solved">Solved</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex flex-wrap gap-2">
            <Badge className="bg-yellow-100 text-yellow-800">
              Pending: {scopedIssues.filter((i) => i.status === "pending").length}
            </Badge>
            <Badge className="bg-blue-100 text-blue-800">
              In Progress: {scopedIssues.filter((i) => i.status === "in-progress").length}
            </Badge>
            <Badge className="bg-green-100 text-green-800">
              Solved: {scopedIssues.filter((i) => i.status === "solved" || i.status === "closed").length}
            </Badge>
          </div>
        </div>
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Issue Type</TableHead>
                <TableHead>Date Reported</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    Loading issues...
                  </TableCell>
                </TableRow>
              ) : filteredIssues.length > 0 ? (
                filteredIssues.map((issue) => (
                  <TableRow key={issue.id}>
                    <TableCell className="font-medium">{issue.reporterName}</TableCell>
                    <TableCell>{issue.department}</TableCell>
                    <TableCell>{issue.issueType}</TableCell>
                    <TableCell>{issue.createdAt ? new Date(issue.createdAt).toLocaleDateString() : "-"}</TableCell>
                    <TableCell>{getStatusBadge(issue.status)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="outline" size="sm" onClick={() => handleViewIssue(issue)}>
                        View Details
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    No issues reported.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {selectedIssue && (
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogContent className="sm:max-w-[600px] w-[95vw] max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Issue Details</DialogTitle>
                <DialogDescription>
                  Reported on {selectedIssue.createdAt ? new Date(selectedIssue.createdAt).toLocaleDateString() : "-"}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="grid grid-cols-4 items-center gap-2">
                  <span className="text-sm font-medium">Employee:</span>
                  <span className="col-span-3 break-words">{selectedIssue.reporterName}</span>
                </div>
                <div className="grid grid-cols-4 items-center gap-2">
                  <span className="text-sm font-medium">Department:</span>
                  <span className="col-span-3 break-words">{selectedIssue.department}</span>
                </div>
                <div className="grid grid-cols-4 items-center gap-2">
                  <span className="text-sm font-medium">Issue Type:</span>
                  <span className="col-span-3 break-words">{selectedIssue.issueType}</span>
                </div>
                <div className="grid grid-cols-4 items-start gap-2">
                  <span className="text-sm font-medium">Description:</span>
                  <span className="col-span-3 break-words">{selectedIssue.description}</span>
                </div>
                <div className="grid grid-cols-4 items-center gap-2">
                  <span className="text-sm font-medium">Current Status:</span>
                  <span className="col-span-3">{getStatusBadge(selectedIssue.status)}</span>
                </div>
                <div className="grid grid-cols-4 items-start gap-2">
                  <span className="text-sm font-medium">Notes:</span>
                  <div className="col-span-3 w-full">
                    <Textarea
                      className="w-full resize-none"
                      placeholder="Add notes about this issue"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={3}
                    />
                  </div>
                </div>
              </div>
              <DialogFooter className="flex-col sm:flex-row gap-2 mt-2">
                <div className="flex flex-wrap gap-2 justify-start w-full sm:w-auto">
                  <Button
                    variant="outline"
                    disabled={saving}
                    onClick={() => void handleStatusChange("pending")}
                    className="border-yellow-500 text-yellow-700 hover:bg-yellow-50"
                    size="sm"
                  >
                    Pending
                  </Button>
                  <Button
                    variant="outline"
                    disabled={saving}
                    onClick={() => void handleStatusChange("in-progress")}
                    className="border-blue-500 text-blue-700 hover:bg-blue-50"
                    size="sm"
                  >
                    In Progress
                  </Button>
                </div>
                <Button
                  disabled={saving}
                  onClick={() => void handleStatusChange("solved")}
                  className="bg-green-600 hover:bg-green-700"
                  size="sm"
                >
                  Mark as Solved
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </CardContent>
    </Card>
  )
}
