"use client"

import { useState, useEffect, useCallback } from "react"
import { Check, X, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import { toast } from "@/components/ui/use-toast"
import {
  getLeaveApplications,
  updateLeaveApplication,
  createAuditLog,
  type LeaveApplication,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

export function LeaveApplications() {
  const { profile } = useAuth()
  const [applications, setApplications] = useState<LeaveApplication[]>([])
  const [activeTab, setActiveTab] = useState("all")
  const [loading, setLoading] = useState(true)

  const loadApplications = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getLeaveApplications({ allUsers: true })
      setApplications(res.applications)
    } catch (error) {
      console.error("Failed to load leave applications:", error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadApplications()
  }, [loadApplications])

  const filteredApplications = applications.filter((app) => {
    if (activeTab === "all") return true
    return app.status.toLowerCase() === activeTab
  })

  const handleDecision = async (app: LeaveApplication, decision: "approved" | "rejected") => {
    try {
      const res = await updateLeaveApplication(app.id, decision, "", profile?.name)
      setApplications((prev) => prev.map((item) => (item.id === app.id ? res.application : item)))
      await createAuditLog({
        eventType: "Leave Review",
        description: `${decision === "approved" ? "Approved" : "Rejected"} ${app.userName}'s ${app.leaveType} request`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})
      toast({
        title: `Leave ${decision}`,
        description: `${app.userName}'s request was marked as ${decision}.`,
      })
    } catch (error) {
      toast({
        title: "Action Failed",
        description: error instanceof Error ? error.message : "Could not update leave request.",
        variant: "destructive",
      })
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Leave Applications</CardTitle>
          <CardDescription>Manage employee leave requests</CardDescription>
        </div>
        <Button variant="outline" size="icon" onClick={() => void loadApplications()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="all" value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-4">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="approved">Approved</TabsTrigger>
            <TabsTrigger value="rejected">Rejected</TabsTrigger>
          </TabsList>
          <TabsContent value={activeTab}>
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                        Loading leave applications...
                      </TableCell>
                    </TableRow>
                  ) : filteredApplications.length > 0 ? (
                    filteredApplications.map((application) => (
                      <TableRow key={application.id}>
                        <TableCell className="font-medium">{application.userName}</TableCell>
                        <TableCell>{application.department}</TableCell>
                        <TableCell>{application.leaveType}</TableCell>
                        <TableCell>
                          {application.startDate} to {application.endDate}
                          <div className="text-xs text-muted-foreground">{application.days} days</div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            className="capitalize"
                            variant={
                              application.status === "approved"
                                ? "default"
                                : application.status === "rejected"
                                  ? "destructive"
                                  : "outline"
                            }
                          >
                            {application.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {application.status === "pending" && (
                            <div className="flex justify-end gap-2">
                              <Button
                                variant="outline"
                                size="icon"
                                className="h-8 w-8"
                                onClick={() => void handleDecision(application, "approved")}
                              >
                                <Check className="h-4 w-4 text-green-600" />
                                <span className="sr-only">Approve</span>
                              </Button>
                              <Button
                                variant="outline"
                                size="icon"
                                className="h-8 w-8"
                                onClick={() => void handleDecision(application, "rejected")}
                              >
                                <X className="h-4 w-4 text-red-600" />
                                <span className="sr-only">Reject</span>
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                        No leave applications found.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  )
}
