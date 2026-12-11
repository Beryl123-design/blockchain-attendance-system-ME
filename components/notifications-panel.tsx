"use client"

import { Bell, Calendar, MapPin, AlertTriangle, Check, CheckCircle2, ArrowRight } from "lucide-react"
import { useState, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { getAttendanceRecords, getLeaveApplications, getIssues, getUsers, type AppUser } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import {
  departmentsMatch,
  getDepartmentDashboardProfile,
  isEffectiveHR,
  isUnassignedDepartment,
  normalizeDepartmentName,
} from "@/lib/departments"

interface NotificationItem {
  id: string
  category: "field" | "leave" | "issue"
  severity: "high" | "medium" | "low"
  title: string
  description: string
  timestamp: string
  badge: string
}

interface NotificationsPanelProps {
  onNavigate?: (category: "field" | "leave" | "issue") => void
}

export function NotificationsPanel({ onNavigate }: NotificationsPanelProps = {}) {
  const { authReady, profile } = useAuth()
  const [items, setItems] = useState<NotificationItem[]>([])
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState(false)

  const loadNotifications = useCallback(async () => {
    if (!authReady || !profile) return
    const isPrivileged = ["admin", "hr", "supervisor"].includes(profile.role)
    const isSupervisor = profile.role === "supervisor"
    const supervisorDept = normalizeDepartmentName(profile.department)
    const nextItems: NotificationItem[] = []

    try {
      const [attendanceRes, leaveRes, issueRes, usersList] = await Promise.all([
        getAttendanceRecords({ allUsers: isPrivileged }).catch(() => ({ records: [] })),
        getLeaveApplications({ allUsers: isPrivileged }).catch(() => ({ applications: [] })),
        getIssues({ allUsers: isPrivileged }).catch(() => ({ issues: [] })),
        isSupervisor ? getUsers(profile).catch(() => [] as AppUser[]) : Promise.resolve([] as AppUser[]),
      ])

      const userById = new Map<string, AppUser>()
      for (const u of usersList) {
        userById.set(u.uid, u)
        userById.set(u.id, u)
      }

      const effectiveHR = isEffectiveHR(profile.role, profile.department)
      const deptProfile = getDepartmentDashboardProfile(profile.department)

      const belongsToScope = (
        userId: string,
        recordDept: string,
        options?: { allowUnassignedGeneral?: boolean; allowCrossDept?: boolean },
      ): boolean => {
        if (!isSupervisor || effectiveHR || options?.allowCrossDept) return true
        if (userId === profile.uid || userId === profile.id) return false
        const member = userById.get(userId)
        if (member && (member.role === "admin" || member.role === "hr")) return false

        const effectiveDept = normalizeDepartmentName(member?.department || recordDept)
        if (departmentsMatch(effectiveDept, supervisorDept)) return true
        if (options?.allowUnassignedGeneral && isUnassignedDepartment(effectiveDept)) return true
        return false
      }

      if (isPrivileged) {
        // Pending field shift GPS reviews (for admins and field/HSE department heads only)
        if (profile.role === "admin" || (isSupervisor && deptProfile.showFieldInspector)) {
          for (const rec of attendanceRes.records) {
            if (
              rec.approvalStatus === "pending" &&
              (Boolean(rec.checkOut) || rec.status === "out") &&
              belongsToScope(rec.userId, rec.department, {
                allowUnassignedGeneral: true,
                allowCrossDept: deptProfile.fieldInspectorCrossDepartment,
              })
            ) {
              const member = userById.get(rec.userId)
              const effectiveDept = normalizeDepartmentName(member?.department || rec.department) || "General"
              const isUnassigned = effectiveDept.toLowerCase() === "general"
              nextItems.push({
                id: `field_pending_${rec.id}`,
                category: "field",
                severity: "high",
                title: `Field Shift Review: ${rec.userName}`,
                description: `${rec.dutyMode === "emergency_callout" ? "Emergency Call-Out" : "Field Work"} on ${rec.date} awaiting GPS & timeframe approval.${isUnassigned && isSupervisor ? " (Unassigned · General)" : ""}`,
                timestamp: rec.checkOut || rec.updatedAt || rec.checkIn,
                badge: "Pending Review",
              })
            }
          }
        }

        // Pending leave requests
        for (const lv of leaveRes.applications) {
          if (lv.status === "pending" && belongsToScope(lv.userId, lv.department)) {
            nextItems.push({
              id: `leave_pending_${lv.id}`,
              category: "leave",
              severity: "medium",
              title: `Leave Request: ${lv.userName}`,
              description: `${lv.leaveType} (${lv.startDate} to ${lv.endDate}, ${lv.days} day${lv.days === 1 ? "" : "s"}) needs review.`,
              timestamp: lv.createdAt || lv.startDate,
              badge: "Pending Leave",
            })
          }
        }

        // Open reported issues
        for (const iss of issueRes.issues) {
          if (
            (iss.status === "pending" || iss.status === "in-progress") &&
            belongsToScope(iss.reporterId, iss.department, {
              allowCrossDept: deptProfile.crossDepartmentIssues,
            })
          ) {
            nextItems.push({
              id: `issue_open_${iss.id}`,
              category: "issue",
              severity: iss.priority === "high" ? "high" : "medium",
              title: `Issue: ${iss.title}`,
              description: `Reported by ${iss.reporterName} (${normalizeDepartmentName(iss.department) || iss.department}) — currently ${iss.status}.`,
              timestamp: iss.updatedAt || iss.createdAt || "",
              badge: iss.priority === "high" ? "High Priority" : "Open Issue",
            })
          }
        }
      } else {
        // Employee personal status notifications (field shifts, leave decisions, issue updates)
        for (const rec of attendanceRes.records.slice(0, 15)) {
          if (rec.approvalStatus === "approved" || rec.approvalStatus === "rejected" || rec.approvalStatus === "pending") {
            nextItems.push({
              id: `my_field_${rec.id}_${rec.approvalStatus}`,
              category: "field",
              severity: rec.approvalStatus === "rejected" ? "high" : "low",
              title: `Field Shift ${rec.approvalStatus === "pending" ? "Submitted" : rec.approvalStatus === "approved" ? "Approved" : "Rejected"}`,
              description:
                rec.approvalStatus === "pending"
                  ? `Your field shift on ${rec.date} is awaiting supervisor GPS review.`
                  : `Your field shift on ${rec.date} was ${rec.approvalStatus}${rec.approvedBy ? ` by ${rec.approvedBy}` : ""}${rec.approvalComment ? `: "${rec.approvalComment}"` : "."}`,
              timestamp: rec.updatedAt || rec.checkOut || rec.checkIn,
              badge: rec.approvalStatus,
            })
          }
        }

        for (const lv of leaveRes.applications.slice(0, 10)) {
          if (lv.status === "approved" || lv.status === "rejected") {
            nextItems.push({
              id: `my_leave_${lv.id}_${lv.status}`,
              category: "leave",
              severity: lv.status === "rejected" ? "high" : "low",
              title: `Leave ${lv.status === "approved" ? "Approved" : "Rejected"}`,
              description: `Your ${lv.leaveType} request (${lv.startDate} to ${lv.endDate}) was ${lv.status}${lv.reviewedBy ? ` by ${lv.reviewedBy}` : ""}.`,
              timestamp: lv.updatedAt || lv.createdAt || lv.startDate,
              badge: lv.status,
            })
          }
        }

        for (const iss of issueRes.issues.slice(0, 10)) {
          if (iss.status === "in-progress" || iss.status === "solved" || iss.status === "closed") {
            nextItems.push({
              id: `my_issue_${iss.id}_${iss.status}`,
              category: "issue",
              severity: "low",
              title: `Issue Update: ${iss.title}`,
              description: `Status updated to "${iss.status}"${iss.notes ? ` — ${iss.notes}` : "."}`,
              timestamp: iss.updatedAt || iss.createdAt || "",
              badge: iss.status,
            })
          }
        }
      }

      nextItems.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
      setItems(nextItems.slice(0, 25))
    } catch {
      // Fail gracefully if notifications cannot be loaded
    }
  }, [authReady, profile])

  useEffect(() => {
    void loadNotifications()
  }, [loadNotifications])

  useEffect(() => {
    if (open) {
      void loadNotifications()
    }
  }, [open, loadNotifications])

  const unreadCount = items.filter((item) => !readIds.has(item.id)).length

  const markAsRead = (id: string) => {
    setReadIds((prev) => new Set(prev).add(id))
  }

  const markAllAsRead = () => {
    setReadIds(new Set(items.map((item) => item.id)))
  }

  const handleOpenItem = (item: NotificationItem) => {
    markAsRead(item.id)
    if (onNavigate) {
      setOpen(false)
      onNavigate(item.category)
    }
  }

  const getIcon = (item: NotificationItem) => {
    if (item.category === "field") return <MapPin className="h-4 w-4 text-steel-blue" />
    if (item.category === "leave") return <Calendar className="h-4 w-4 text-emerald-600" />
    if (item.severity === "high") return <AlertTriangle className="h-4 w-4 text-red-600" />
    return <CheckCircle2 className="h-4 w-4 text-steel-blue" />
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="icon" className="relative" aria-label="Notifications">
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <Badge
              variant="destructive"
              className="absolute -right-2 -top-2 h-5 w-5 rounded-full p-0 text-xs flex items-center justify-center"
            >
              {unreadCount}
            </Badge>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader className="flex flex-row items-center justify-between">
          <SheetTitle>Notifications</SheetTitle>
          {unreadCount > 0 && (
            <Button variant="ghost" size="sm" onClick={markAllAsRead}>
              Mark all read
            </Button>
          )}
        </SheetHeader>
        <ScrollArea className="h-[calc(100vh-8rem)] pr-4">
          <div className="mt-4 space-y-3">
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                You&apos;re all caught up — no new notifications.
              </p>
            ) : (
              items.map((item) => {
                const isRead = readIds.has(item.id)
                return (
                  <div
                    key={item.id}
                    className={`relative rounded-lg border p-4 ${isRead ? "bg-background" : "bg-muted/60"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3">
                        <div className="rounded-full bg-primary/10 p-2 mt-0.5">{getIcon(item)}</div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-semibold">{item.title}</h4>
                            <Badge variant="outline" className="text-[10px] capitalize">
                              {item.badge}
                            </Badge>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            {item.timestamp && (
                              <p className="text-xs text-muted-foreground">
                                {new Date(item.timestamp).toLocaleString()}
                              </p>
                            )}
                            {onNavigate && (
                              <Button
                                type="button"
                                variant="link"
                                size="sm"
                                className="h-auto p-0 text-xs text-steel-blue"
                                onClick={() => handleOpenItem(item)}
                              >
                                Review now
                                <ArrowRight className="ml-1 h-3 w-3" />
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                      {!isRead && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          onClick={() => markAsRead(item.id)}
                        >
                          <Check className="h-4 w-4" />
                          <span className="sr-only">Mark as read</span>
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  )
}
