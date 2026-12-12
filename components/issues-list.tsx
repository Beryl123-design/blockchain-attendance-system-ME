"use client"

import type React from "react"
import { useState, useEffect, useCallback, useMemo } from "react"
import {
  AlertCircle,
  ArrowUpRight,
  Briefcase,
  Building2,
  CheckCircle,
  Clock,
  Crown,
  Download,
  FileText,
  RefreshCw,
  Shield,
  ShieldAlert,
  Wrench,
} from "lucide-react"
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
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/use-toast"
import { getIssues, updateIssue, getUsers, createAuditLog, type AppUser, type IssueRecord } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import {
  ECG_ALL_ORG_UNITS,
  departmentsMatch,
  getDirectorateForDepartment,
  normalizeDepartmentName,
} from "@/lib/departments"

export type IssuesListMode = "admin" | "department" | "hse" | "it" | "hr" | "ciso" | "director" | "md"

interface IssuesListProps {
  departmentFilter?: string
  directorDepartments?: string[]
  mode?: IssuesListMode
  headerAction?: React.ReactNode
  onChanged?: () => void
}

function getAssignedOwnerLabel(issue: IssueRecord): string {
  if (issue.escalated && issue.routingTarget === "director") {
    return "Managing Director (Escalated)"
  }
  if (issue.escalated) return "System Admin (Escalated)"
  if (issue.routingTarget === "ciso") return "CISO Office (InfoSec)"
  if (issue.routingTarget === "md") return "Managing Director"
  if (issue.routingTarget === "director") {
    return getDirectorateForDepartment(issue.department).replace(/^Directorate of /, "Director of ")
  }
  if (issue.routingTarget === "admin") return "System Admin / IT"
  if (issue.routingTarget === "hse") return "HSE Dept Head"
  return `${issue.department} Dept Head`
}

export function IssuesList({
  departmentFilter,
  directorDepartments,
  mode,
  headerAction,
  onChanged,
}: IssuesListProps = {}) {
  const { profile } = useAuth()
  const [issues, setIssues] = useState<IssueRecord[]>([])
  const [selectedIssue, setSelectedIssue] = useState<IssueRecord | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [statusFilter, setStatusFilter] = useState("all")
  const [deptAuditFilter, setDeptAuditFilter] = useState("all")
  const [activeView, setActiveView] = useState<"actionable" | "audit_log">("actionable")
  const [notes, setNotes] = useState("")
  const [showEscalationBox, setShowEscalationBox] = useState(false)
  const [escalationReason, setEscalationReason] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const effectiveMode: IssuesListMode = useMemo(() => {
    if (mode) return mode
    if (profile?.role === "ciso") return "ciso"
    if (profile?.role === "md") return "md"
    if (profile?.role === "director") return "director"
    if (profile?.role === "admin") return "admin"
    if (profile?.role === "hr") return "hr"
    const normDept = normalizeDepartmentName(departmentFilter || profile?.department)
    if (normDept === "Health, Safety & Environment (HSE)") return "hse"
    if (normDept === "Information Technology (IT)") return "it"
    return "department"
  }, [mode, profile?.role, profile?.department, departmentFilter])

  const hasSplitAuditView =
    effectiveMode === "admin" ||
    effectiveMode === "hr" ||
    effectiveMode === "ciso" ||
    effectiveMode === "director" ||
    effectiveMode === "md"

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

  // Partition issues strictly according to organizational ownership & separation of duties
  const { actionableIssues, auditLogIssues } = useMemo(() => {
    if (effectiveMode === "ciso") {
      return {
        actionableIssues: issues.filter((i) => i.routingTarget === "ciso"),
        auditLogIssues: issues.filter((i) => i.routingTarget !== "ciso"),
      }
    }

    if (effectiveMode === "md") {
      const isMdActionable = (i: IssueRecord) =>
        i.routingTarget === "md" || (Boolean(i.escalated) && i.routingTarget === "director")
      return {
        actionableIssues: issues.filter(isMdActionable),
        auditLogIssues: issues.filter((i) => !isMdActionable(i)),
      }
    }

    if (effectiveMode === "director") {
      const depts = directorDepartments || []
      const inDirectorate = (dept: string) => depts.some((d) => departmentsMatch(dept, d))
      const isDirActionable = (i: IssueRecord) =>
        i.routingTarget === "director" && !i.escalated && inDirectorate(i.department)
      return {
        actionableIssues: issues.filter(isDirActionable),
        auditLogIssues: issues.filter((i) => inDirectorate(i.department) && !isDirActionable(i)),
      }
    }

    if (effectiveMode === "admin") {
      // Admin handles technical/IT issues and dept-head escalations, NEVER CISO incidents or Director->MD escalations
      const isAdminActionable = (i: IssueRecord) =>
        i.routingTarget === "admin" ||
        (Boolean(i.escalated) && i.routingTarget !== "director" && i.routingTarget !== "ciso" && i.routingTarget !== "md")
      return {
        actionableIssues: issues.filter(isAdminActionable),
        auditLogIssues: issues.filter((i) => !isAdminActionable(i)),
      }
    }

    if (effectiveMode === "hr") {
      const isHrActionable = (i: IssueRecord) =>
        departmentsMatch(i.department, "Human Resources") && i.routingTarget === "department" && !i.escalated
      return {
        actionableIssues: issues.filter(isHrActionable),
        auditLogIssues: issues.filter((i) => !isHrActionable(i)),
      }
    }

    if (effectiveMode === "hse") {
      return {
        actionableIssues: issues.filter(
          (i) =>
            i.routingTarget === "hse" ||
            (departmentsMatch(i.department, "Health, Safety & Environment (HSE)") &&
              i.routingTarget === "department"),
        ),
        auditLogIssues: [] as IssueRecord[],
      }
    }

    if (effectiveMode === "it") {
      return {
        actionableIssues: issues.filter(
          (i) =>
            i.routingTarget !== "ciso" &&
            i.routingTarget !== "director" &&
            i.routingTarget !== "md" &&
            (i.routingTarget === "admin" ||
              Boolean(i.escalated) ||
              departmentsMatch(i.department, "Information Technology (IT)")),
        ),
        auditLogIssues: [] as IssueRecord[],
      }
    }

    const targetDept = departmentFilter || normalizeDepartmentName(profile?.department)
    return {
      actionableIssues: targetDept
        ? issues.filter((i) => departmentsMatch(i.department, targetDept))
        : issues,
      auditLogIssues: [] as IssueRecord[],
    }
  }, [effectiveMode, issues, departmentFilter, directorDepartments, profile?.department])

  const displayedPool = hasSplitAuditView && activeView === "audit_log" ? auditLogIssues : actionableIssues

  const filteredIssues = useMemo(() => {
    return displayedPool.filter((issue) => {
      if (statusFilter !== "all" && issue.status.toLowerCase() !== statusFilter.toLowerCase()) {
        return false
      }
      if (hasSplitAuditView && activeView === "audit_log" && deptAuditFilter !== "all") {
        if (!departmentsMatch(issue.department, deptAuditFilter)) return false
      }
      return true
    })
  }, [displayedPool, statusFilter, hasSplitAuditView, activeView, deptAuditFilter])

  const canResolveSelected = useMemo(() => {
    if (!selectedIssue) return false
    if (hasSplitAuditView && activeView === "audit_log") return false
    if (effectiveMode === "ciso") {
      return selectedIssue.routingTarget === "ciso"
    }
    if (effectiveMode === "md") {
      return (
        selectedIssue.routingTarget === "md" ||
        (Boolean(selectedIssue.escalated) && selectedIssue.routingTarget === "director")
      )
    }
    if (effectiveMode === "director") {
      const depts = directorDepartments || []
      return (
        selectedIssue.routingTarget === "director" &&
        !selectedIssue.escalated &&
        depts.some((d) => departmentsMatch(selectedIssue.department, d))
      )
    }
    if (effectiveMode === "admin") {
      return (
        selectedIssue.routingTarget === "admin" ||
        (Boolean(selectedIssue.escalated) &&
          selectedIssue.routingTarget !== "director" &&
          selectedIssue.routingTarget !== "ciso" &&
          selectedIssue.routingTarget !== "md")
      )
    }
    if (effectiveMode === "hse") {
      return (
        selectedIssue.routingTarget === "hse" ||
        (departmentsMatch(selectedIssue.department, "Health, Safety & Environment (HSE)") &&
          selectedIssue.routingTarget === "department")
      )
    }
    if (effectiveMode === "it") {
      return (
        selectedIssue.routingTarget !== "ciso" &&
        selectedIssue.routingTarget !== "director" &&
        selectedIssue.routingTarget !== "md" &&
        (selectedIssue.routingTarget === "admin" ||
          Boolean(selectedIssue.escalated) ||
          departmentsMatch(selectedIssue.department, "Information Technology (IT)"))
      )
    }
    if (effectiveMode === "hr") {
      return (
        departmentsMatch(selectedIssue.department, "Human Resources") &&
        selectedIssue.routingTarget === "department" &&
        !selectedIssue.escalated
      )
    }
    // Regular department head resolves their department's operational issues (not upward director/ciso/md tickets)
    return selectedIssue.routingTarget === "department" && !selectedIssue.escalated
  }, [selectedIssue, hasSplitAuditView, activeView, effectiveMode, directorDepartments])

  const canEscalateSelected = useMemo(() => {
    if (!selectedIssue) return false
    if (effectiveMode === "admin" || effectiveMode === "it" || effectiveMode === "md" || effectiveMode === "ciso") {
      return false
    }
    if (!canResolveSelected) return false
    if (selectedIssue.escalated) return false
    if (selectedIssue.status === "solved" || selectedIssue.status === "closed") return false
    return true
  }, [selectedIssue, effectiveMode, canResolveSelected])

  const escalationTargetLabel = effectiveMode === "director" ? "Managing Director" : "System Admin / IT"

  const handleViewIssue = (issue: IssueRecord) => {
    setSelectedIssue(issue)
    setNotes(issue.notes || "")
    setShowEscalationBox(false)
    setEscalationReason("")
    setIsDialogOpen(true)
  }

  const handleStatusChange = async (status: IssueRecord["status"]) => {
    if (!selectedIssue) return
    setSaving(true)
    try {
      const res = await updateIssue(selectedIssue.id, {
        status,
        notes,
        resolvedBy: status === "solved" || status === "closed" ? profile?.name || "Leader" : undefined,
      })
      setIssues((prev) => prev.map((item) => (item.id === selectedIssue.id ? res.issue : item)))
      await createAuditLog({
        eventType: "Issue Management",
        description: `${profile?.name || "Leader"} marked "${selectedIssue.title}" (${selectedIssue.department}) as ${status}`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})
      toast({
        title: "Issue Updated",
        description: `Issue marked as ${status}.`,
      })
      setIsDialogOpen(false)
      onChanged?.()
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

  const handleEscalate = async () => {
    if (!selectedIssue) return
    if (escalationReason.trim().length < 5) {
      toast({
        title: "Escalation Reason Needed",
        description: `Please briefly explain why ${escalationTargetLabel} intervention is required.`,
        variant: "destructive",
      })
      return
    }
    setSaving(true)
    try {
      const res = await updateIssue(selectedIssue.id, {
        status: selectedIssue.status === "pending" ? "in-progress" : selectedIssue.status,
        notes: notes.trim() || selectedIssue.notes,
        escalated: true,
        escalatedBy: profile?.name || "Leader",
        escalatedAt: new Date().toISOString(),
        escalationReason: escalationReason.trim(),
      })
      setIssues((prev) => prev.map((item) => (item.id === selectedIssue.id ? res.issue : item)))
      await createAuditLog({
        eventType: "Issue Escalated",
        description: `${profile?.name || "Leader"} escalated "${selectedIssue.title}" (${selectedIssue.department}) to ${escalationTargetLabel}: ${escalationReason.trim()}`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})
      toast({
        title: `Escalated to ${escalationTargetLabel}`,
        description: `This issue has been forwarded to ${escalationTargetLabel}'s actionable queue.`,
      })
      setIsDialogOpen(false)
      onChanged?.()
    } catch (error) {
      toast({
        title: "Escalation Failed",
        description: error instanceof Error ? error.message : "Could not escalate issue.",
        variant: "destructive",
      })
    } finally {
      setSaving(false)
    }
  }

  const handleExportAuditCsv = () => {
    const header = ["Date Reported", "Reporter", "Department", "Issue Type", "Assigned Owner", "Status", "Resolved By", "Notes"]
    const rows = filteredIssues.map((iss) => [
      iss.createdAt ? new Date(iss.createdAt).toLocaleDateString() : "",
      iss.reporterName,
      iss.department,
      iss.issueType,
      getAssignedOwnerLabel(iss),
      iss.status,
      iss.resolvedBy || "",
      iss.notes || "",
    ])
    const csv = [header, ...rows]
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n")

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `ecg-issues-audit-log-${new Date().toISOString().split("T")[0]}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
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

  const getOwnerBadge = (issue: IssueRecord) => {
    if (issue.escalated && issue.routingTarget === "director") {
      return (
        <Badge variant="outline" className="border-indigo-300 bg-indigo-50 text-indigo-900 text-xs">
          <Crown className="mr-1 h-3 w-3" />
          Escalated to MD
        </Badge>
      )
    }
    if (issue.escalated) {
      return (
        <Badge variant="outline" className="border-red-200 bg-red-50 text-red-800 text-xs">
          <ArrowUpRight className="mr-1 h-3 w-3" />
          Escalated to Admin
        </Badge>
      )
    }
    if (issue.routingTarget === "ciso") {
      return (
        <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-900 text-xs">
          <Shield className="mr-1 h-3 w-3" />
          CISO Office
        </Badge>
      )
    }
    if (issue.routingTarget === "md") {
      return (
        <Badge variant="outline" className="border-indigo-300 bg-indigo-50 text-indigo-900 text-xs">
          <Crown className="mr-1 h-3 w-3" />
          Managing Director
        </Badge>
      )
    }
    if (issue.routingTarget === "director") {
      return (
        <Badge variant="outline" className="border-blue-300 bg-blue-50 text-navy text-xs">
          <Briefcase className="mr-1 h-3 w-3" />
          Directorate Head
        </Badge>
      )
    }
    if (issue.routingTarget === "admin") {
      return (
        <Badge variant="outline" className="border-sky-200 bg-sky-50 text-steel-blue text-xs">
          <Wrench className="mr-1 h-3 w-3" />
          System Admin / IT
        </Badge>
      )
    }
    if (issue.routingTarget === "hse") {
      return (
        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-900 text-xs">
          <ShieldAlert className="mr-1 h-3 w-3" />
          HSE Dept Head
        </Badge>
      )
    }
    return (
      <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-700 text-xs">
        <Building2 className="mr-1 h-3 w-3" />
        {issue.department} Head
      </Badge>
    )
  }

  const actionableOpenCount = actionableIssues.filter((i) => i.status !== "solved" && i.status !== "closed").length
  const auditTotalCount = auditLogIssues.length

  const actionableTabLabel =
    effectiveMode === "ciso"
      ? "Cybersecurity Incident Queue"
      : effectiveMode === "md"
        ? "Executive Queue & Escalations"
        : effectiveMode === "director"
          ? "Directorate Leadership Queue"
          : effectiveMode === "hr"
            ? "HR Department Issues"
            : "System & Escalated Queue"

  const auditTabLabel =
    effectiveMode === "ciso"
      ? "All Org Issues (Security Reference)"
      : effectiveMode === "md"
        ? "Org-Wide Issues Audit Log (Read-Only)"
        : effectiveMode === "director"
          ? "Directorate Staff Issues (Read-Only)"
          : "Departmental Audit Log (Read-Only)"

  const cardTitle =
    effectiveMode === "ciso"
      ? activeView === "audit_log"
        ? "Organization-Wide Issues (CISO Read-Only Reference)"
        : "Cybersecurity & Tampering Incidents (CISO Queue)"
      : effectiveMode === "md"
        ? activeView === "audit_log"
          ? "Organization-Wide Issues Audit Log (Read-Only)"
          : "Managing Director Executive Escalations"
        : effectiveMode === "director"
          ? activeView === "audit_log"
            ? "Directorate Staff Issues (Read-Only)"
            : "Directorate Leadership Issues"
          : effectiveMode === "admin"
            ? activeView === "audit_log"
              ? "Departmental & Executive Audit Log (Read-Only)"
              : "System & Escalated Issues"
            : effectiveMode === "hr"
              ? activeView === "audit_log"
                ? "All Departmental Issues (Reference Log)"
                : "Human Resources Team Issues"
              : effectiveMode === "hse"
                ? "Safety Hazards & HSE Incidents"
                : effectiveMode === "it"
                  ? "IT & Platform Support Queue"
                  : departmentFilter
                    ? `${departmentFilter} Team Issues`
                    : "Department Issues"

  const cardDescription =
    effectiveMode === "ciso"
      ? activeView === "audit_log"
        ? "Read-only visibility into operational and IT issues across ECG for security correlation."
        : "Unauthorized access, GPS spoofing, attendance tampering, and security vulnerability reports handled independently of IT."
      : effectiveMode === "md"
        ? activeView === "audit_log"
          ? "Complete read-only ledger of issues managed across all Directorates, Departments, HSE, IT, and CISO."
          : "Executive issues reported by Directorate Heads, CISO, Internal Audit, and items escalated by Directors."
        : effectiveMode === "director"
          ? activeView === "audit_log"
            ? "Read-only visibility of operational issues being handled by Department Heads in your Directorate."
            : "Issues reported by Department Heads and System Admin in your Directorate. Resolve here or escalate to the Managing Director."
          : effectiveMode === "admin"
            ? activeView === "audit_log"
              ? "Departmental, CISO security, and executive issues are resolved by their respective owners and archived here for audit reference."
              : "Only platform/technical issues and items escalated by Department Heads require System Administrator action."
            : effectiveMode === "hr"
              ? activeView === "audit_log"
                ? "Read-only overview of issues owned by other Department Heads across ECG."
                : "Resolve HR operational issues or escalate technical blockers to System Admin."
              : effectiveMode === "hse"
                ? "Safety hazards reported across ECG departments and HSE team issues."
                : effectiveMode === "it"
                  ? "Technical system, check-in, GPS, blockchain, and IT support tickets."
                  : `Resolve operational issues reported by ${departmentFilter || "your"} staff, or escalate technical blockers to System Admin.`

  const filterDeptList =
    effectiveMode === "director" && directorDepartments && directorDepartments.length > 0
      ? directorDepartments
      : [...ECG_ALL_ORG_UNITS]

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <CardTitle className="text-navy">{cardTitle}</CardTitle>
          <CardDescription>{cardDescription}</CardDescription>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasSplitAuditView && activeView === "audit_log" && (
            <Button variant="outline" size="sm" onClick={handleExportAuditCsv} disabled={filteredIssues.length === 0}>
              <Download className="h-4 w-4 mr-1.5" />
              Export Audit CSV
            </Button>
          )}
          {headerAction}
          <Button variant="outline" size="icon" onClick={() => void loadIssues()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {hasSplitAuditView && (
          <div className="flex flex-wrap items-center gap-2 border-b pb-3">
            <Button
              type="button"
              size="sm"
              variant={activeView === "actionable" ? "default" : "outline"}
              className={activeView === "actionable" ? "bg-steel-blue hover:bg-steel-blue/90 text-white" : ""}
              onClick={() => setActiveView("actionable")}
            >
              {effectiveMode === "ciso" ? (
                <Shield className="h-3.5 w-3.5 mr-1.5" />
              ) : effectiveMode === "md" ? (
                <Crown className="h-3.5 w-3.5 mr-1.5" />
              ) : effectiveMode === "director" ? (
                <Briefcase className="h-3.5 w-3.5 mr-1.5" />
              ) : (
                <Wrench className="h-3.5 w-3.5 mr-1.5" />
              )}
              {actionableTabLabel}
              <Badge
                variant="secondary"
                className={`ml-2 text-[11px] ${
                  activeView === "actionable" ? "bg-white/20 text-white" : "bg-amber-100 text-amber-900"
                }`}
              >
                {actionableOpenCount} open
              </Badge>
            </Button>

            <Button
              type="button"
              size="sm"
              variant={activeView === "audit_log" ? "default" : "outline"}
              className={activeView === "audit_log" ? "bg-steel-blue hover:bg-steel-blue/90 text-white" : ""}
              onClick={() => setActiveView("audit_log")}
            >
              <FileText className="h-3.5 w-3.5 mr-1.5" />
              {auditTabLabel}
              <Badge
                variant="secondary"
                className={`ml-2 text-[11px] ${
                  activeView === "audit_log" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
                }`}
              >
                {auditTotalCount} logged
              </Badge>
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[165px]">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="in-progress">In Progress</SelectItem>
                <SelectItem value="solved">Solved</SelectItem>
              </SelectContent>
            </Select>

            {hasSplitAuditView && activeView === "audit_log" && (
              <Select value={deptAuditFilter} onValueChange={setDeptAuditFilter}>
                <SelectTrigger className="w-[220px]">
                  <SelectValue placeholder="Filter by department" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Units</SelectItem>
                  {filterDeptList.map((dept) => (
                    <SelectItem key={dept} value={dept}>
                      {dept}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Badge className="bg-yellow-100 text-yellow-800 hover:bg-yellow-100">
              Pending: {displayedPool.filter((i) => i.status === "pending").length}
            </Badge>
            <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
              In Progress: {displayedPool.filter((i) => i.status === "in-progress").length}
            </Badge>
            <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
              Solved: {displayedPool.filter((i) => i.status === "solved" || i.status === "closed").length}
            </Badge>
          </div>
        </div>

        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reporter</TableHead>
                <TableHead>Unit / Dept</TableHead>
                <TableHead>Issue Type</TableHead>
                <TableHead>Assigned Owner</TableHead>
                <TableHead>Date Reported</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                    Loading issues...
                  </TableCell>
                </TableRow>
              ) : filteredIssues.length > 0 ? (
                filteredIssues.map((issue) => (
                  <TableRow key={issue.id}>
                    <TableCell className="font-medium">{issue.reporterName}</TableCell>
                    <TableCell>{issue.department}</TableCell>
                    <TableCell>{issue.issueType}</TableCell>
                    <TableCell>{getOwnerBadge(issue)}</TableCell>
                    <TableCell>{issue.createdAt ? new Date(issue.createdAt).toLocaleDateString() : "-"}</TableCell>
                    <TableCell>{getStatusBadge(issue.status)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="outline" size="sm" onClick={() => handleViewIssue(issue)}>
                        {hasSplitAuditView && activeView === "audit_log" ? "Inspect Log" : "View Details"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                    {activeView === "actionable"
                      ? `No open items in ${actionableTabLabel.toLowerCase()}.`
                      : "No issues found for this filter."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {selectedIssue && (
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogContent className="sm:max-w-[620px] w-[95vw] max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>
                  {canResolveSelected ? "Manage Issue" : "Issue Audit Record (Read-Only)"}
                </DialogTitle>
                <DialogDescription>
                  Reported on {selectedIssue.createdAt ? new Date(selectedIssue.createdAt).toLocaleDateString() : "-"} ·{" "}
                  Assigned to {getAssignedOwnerLabel(selectedIssue)}
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-3.5 py-3 text-sm">
                <div className="grid grid-cols-4 items-center gap-2">
                  <span className="font-medium text-muted-foreground">Reporter:</span>
                  <span className="col-span-3 font-medium">{selectedIssue.reporterName}</span>
                </div>
                <div className="grid grid-cols-4 items-center gap-2">
                  <span className="font-medium text-muted-foreground">Department:</span>
                  <span className="col-span-3">{selectedIssue.department}</span>
                </div>
                <div className="grid grid-cols-4 items-center gap-2">
                  <span className="font-medium text-muted-foreground">Issue Type:</span>
                  <span className="col-span-3">{selectedIssue.issueType}</span>
                </div>
                <div className="grid grid-cols-4 items-center gap-2">
                  <span className="font-medium text-muted-foreground">Owner:</span>
                  <span className="col-span-3">{getOwnerBadge(selectedIssue)}</span>
                </div>
                <div className="grid grid-cols-4 items-start gap-2">
                  <span className="font-medium text-muted-foreground">Description:</span>
                  <span className="col-span-3 break-words">{selectedIssue.description}</span>
                </div>
                <div className="grid grid-cols-4 items-center gap-2">
                  <span className="font-medium text-muted-foreground">Status:</span>
                  <span className="col-span-3 flex items-center gap-2">
                    {getStatusBadge(selectedIssue.status)}
                    {selectedIssue.resolvedBy && (
                      <span className="text-xs text-muted-foreground">by {selectedIssue.resolvedBy}</span>
                    )}
                  </span>
                </div>

                {selectedIssue.escalated && (
                  <div className="rounded-md border border-red-200 bg-red-50/70 p-3 text-xs text-red-900 space-y-1">
                    <p className="font-semibold">
                      Escalated to{" "}
                      {selectedIssue.routingTarget === "director" ? "Managing Director" : "System Admin"} by{" "}
                      {selectedIssue.escalatedBy || "Leader"}
                    </p>
                    {selectedIssue.escalationReason && <p>Reason: {selectedIssue.escalationReason}</p>}
                  </div>
                )}

                {canResolveSelected ? (
                  <div className="grid grid-cols-4 items-start gap-2 pt-1">
                    <span className="font-medium text-muted-foreground">Resolution Notes:</span>
                    <div className="col-span-3 w-full">
                      <Textarea
                        className="w-full resize-none"
                        placeholder="Record investigation findings or resolution steps..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        rows={3}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="rounded-md border bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                    <p className="font-medium text-navy">Audit / Governance Record</p>
                    <p>
                      This issue is owned by <strong>{getAssignedOwnerLabel(selectedIssue)}</strong> and is archived here
                      for organizational visibility and future audit reference.
                    </p>
                    {selectedIssue.notes && (
                      <p className="pt-1 border-t mt-1.5">
                        <strong>Owner Notes:</strong> {selectedIssue.notes}
                      </p>
                    )}
                  </div>
                )}

                {canEscalateSelected && showEscalationBox && (
                  <div className="rounded-md border border-amber-200 bg-amber-50/60 p-3 space-y-2">
                    <Label htmlFor="escalation-reason" className="text-xs font-semibold text-amber-950">
                      Escalation Reason (sent to {escalationTargetLabel})
                    </Label>
                    <Textarea
                      id="escalation-reason"
                      rows={2}
                      placeholder={`Explain why ${escalationTargetLabel} intervention is required...`}
                      value={escalationReason}
                      onChange={(e) => setEscalationReason(e.target.value)}
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowEscalationBox(false)}
                        disabled={saving}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="bg-amber-600 hover:bg-amber-700 text-white"
                        disabled={saving}
                        onClick={() => void handleEscalate()}
                      >
                        <ArrowUpRight className="mr-1 h-3.5 w-3.5" />
                        Confirm Escalation
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {canResolveSelected ? (
                <DialogFooter className="flex-col sm:flex-row justify-between gap-2 mt-2">
                  <div className="flex flex-wrap gap-2">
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
                    {canEscalateSelected && !showEscalationBox && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={saving}
                        onClick={() => setShowEscalationBox(true)}
                        className="border-amber-400 text-amber-800 hover:bg-amber-50"
                        size="sm"
                      >
                        <ArrowUpRight className="mr-1 h-3.5 w-3.5" />
                        Escalate to {effectiveMode === "director" ? "Managing Director" : "Admin"}
                      </Button>
                    )}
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
              ) : (
                <DialogFooter>
                  <Button variant="outline" size="sm" onClick={() => setIsDialogOpen(false)}>
                    Close
                  </Button>
                </DialogFooter>
              )}
            </DialogContent>
          </Dialog>
        )}
      </CardContent>
    </Card>
  )
}
