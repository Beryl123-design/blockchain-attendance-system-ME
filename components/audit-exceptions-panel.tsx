"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  FileWarning,
  Plus,
  RefreshCw,
  ShieldCheck,
  Search,
  Send,
  CheckCircle2,
  Download,
  Loader2,
  Calendar,
  Building2,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { toast } from "@/components/ui/use-toast"
import { cn } from "@/lib/utils"
import { useAuth } from "@/components/auth-provider"
import {
  getAuditExceptions,
  createAuditException,
  submitAuditRemediation,
  signOffAuditException,
  createAuditLog,
  type AuditExceptionRecord,
  type AuditExceptionSeverity,
  type AuditExceptionStatus,
} from "@/lib/api-client"
import { ECG_DEPARTMENTS, departmentsMatch, normalizeDepartmentName } from "@/lib/departments"

interface AuditExceptionsPanelProps {
  mode: "auditor" | "department" | "admin"
  department?: string
  departments?: string[]
  scopeLabel?: string
  onChanged?: () => void
}

const AUDIT_CATEGORIES = [
  "Attendance Discrepancy",
  "Field GPS Variance",
  "Expense Claim Exception",
  "Payroll Variance",
  "Access & RBAC Control",
  "Blockchain Hash Mismatch",
  "Safety Compliance Gap",
  "Procurement / Requisition Control",
] as const

const SEVERITY_BADGES: Record<AuditExceptionSeverity, string> = {
  low: "bg-slate-100 text-slate-700 border-slate-200",
  medium: "bg-amber-100 text-amber-900 border-amber-200",
  high: "bg-orange-100 text-orange-900 border-orange-200",
  critical: "bg-red-100 text-red-800 border-red-200",
}

const STATUS_META: Record<AuditExceptionStatus, { label: string; badgeClass: string }> = {
  open: { label: "Open Finding", badgeClass: "bg-red-50 text-red-800 border-red-200" },
  remediation_submitted: { label: "Remediation Submitted", badgeClass: "bg-amber-100 text-amber-900 border-amber-200" },
  signed_off: { label: "Compliance Signed Off", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  closed: { label: "Closed", badgeClass: "bg-slate-200 text-slate-800 border-slate-300" },
}

export function AuditExceptionsPanel({
  mode,
  department,
  departments,
  scopeLabel,
  onChanged,
}: AuditExceptionsPanelProps) {
  const { profile } = useAuth()
  const [exceptions, setExceptions] = useState<AuditExceptionRecord[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState("all")
  const [searchQuery, setSearchQuery] = useState("")

  // Raise Exception dialog (Auditor / Admin)
  const [createOpen, setCreateOpen] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [title, setTitle] = useState("")
  const [category, setCategory] = useState<string>(AUDIT_CATEGORIES[0])
  const [severity, setSeverity] = useState<AuditExceptionSeverity>("medium")
  const [targetDepartment, setTargetDepartment] = useState<string>("Engineering")
  const [referenceType, setReferenceType] = useState("attendance")
  const [referenceId, setReferenceId] = useState("")
  const [dueDate, setDueDate] = useState("")
  const [findingSummary, setFindingSummary] = useState("")
  const [recommendation, setRecommendation] = useState("")

  // Submit Remediation dialog (Department Head / HR)
  const [remediationTarget, setRemediationTarget] = useState<AuditExceptionRecord | null>(null)
  const [remediationResponse, setRemediationResponse] = useState("")
  const [isSubmittingRemediation, setIsSubmittingRemediation] = useState(false)

  // Compliance Sign-Off dialog (Internal Audit / Admin)
  const [signOffTarget, setSignOffTarget] = useState<AuditExceptionRecord | null>(null)
  const [signOffDecision, setSignOffDecision] = useState<"signed_off" | "closed" | "open">("signed_off")
  const [signOffNotes, setSignOffNotes] = useState("")
  const [isSigningOff, setIsSigningOff] = useState(false)

  const canIssueAndSignOff = mode === "auditor"
  const isAdminOversight = mode === "admin"
  const deptScopeList = useMemo(() => {
    if (mode !== "department") return [] as string[]
    if (departments && departments.length > 0) {
      return departments.map((d) => normalizeDepartmentName(d)).filter(Boolean)
    }
    const single = normalizeDepartmentName(department || profile?.department)
    return single ? [single] : []
  }, [mode, department, departments, profile?.department])

  const displayScope = useMemo(() => {
    if (mode !== "department") return ""
    if (scopeLabel) return scopeLabel
    if (deptScopeList.length === 1) return deptScopeList[0]
    if (deptScopeList.length > 1) return "All Departments"
    return "Department"
  }, [mode, scopeLabel, deptScopeList])

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsLoading(true)
    try {
      const all = await getAuditExceptions()
      const scoped =
        deptScopeList.length > 0
          ? all.filter((e) => deptScopeList.some((d) => departmentsMatch(e.targetDepartment, d)))
          : all
      setExceptions(scoped)
    } catch (error) {
      toast({
        title: "Failed to Load Audit Exceptions",
        description: error instanceof Error ? error.message : "Could not load audit findings.",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }, [profile, deptScopeList])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const counts = useMemo(() => {
    const open = exceptions.filter((e) => e.status === "open").length
    const awaitingSignOff = exceptions.filter((e) => e.status === "remediation_submitted").length
    const signedOff = exceptions.filter((e) => e.status === "signed_off" || e.status === "closed").length
    const critical = exceptions.filter(
      (e) => (e.severity === "high" || e.severity === "critical") && e.status !== "signed_off" && e.status !== "closed",
    ).length
    return { total: exceptions.length, open, awaitingSignOff, signedOff, critical }
  }, [exceptions])

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return exceptions.filter((e) => {
      if (statusFilter !== "all" && e.status !== statusFilter) return false
      if (!q) return true
      return (
        e.reportNumber.toLowerCase().includes(q) ||
        e.title.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.targetDepartment.toLowerCase().includes(q) ||
        e.findingSummary.toLowerCase().includes(q)
      )
    })
  }, [exceptions, statusFilter, searchQuery])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return
    if (title.trim().length < 3 || findingSummary.trim().length < 5 || recommendation.trim().length < 5) {
      toast({
        title: "Incomplete Exception Report",
        description: "Provide a clear title, finding summary, and audit recommendation.",
        variant: "destructive",
      })
      return
    }
    setIsCreating(true)
    try {
      const created = await createAuditException({
        title: title.trim(),
        category,
        severity,
        targetDepartment,
        referenceType: referenceType !== "general" ? referenceType : null,
        referenceId: referenceId.trim() || null,
        findingSummary: findingSummary.trim(),
        recommendation: recommendation.trim(),
        dueDate: dueDate || null,
        raisedByName: profile.name,
      })
      await createAuditLog({
        eventType: "Audit Exception Raised",
        description: `${profile.name} raised ${severity.toUpperCase()} audit exception ${created.reportNumber} for ${created.targetDepartment}: ${created.title}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "Audit Exception Issued",
        description: `${created.reportNumber} has been assigned to ${created.targetDepartment} for remediation.`,
      })
      setTitle("")
      setReferenceId("")
      setDueDate("")
      setFindingSummary("")
      setRecommendation("")
      setCreateOpen(false)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Creation Failed",
        description: error instanceof Error ? error.message : "Could not issue audit exception.",
        variant: "destructive",
      })
    } finally {
      setIsCreating(false)
    }
  }

  const handleSubmitRemediation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile || !remediationTarget) return
    if (remediationResponse.trim().length < 5) {
      toast({
        title: "Remediation Details Required",
        description: "Explain the corrective action completed before submitting to Internal Audit.",
        variant: "destructive",
      })
      return
    }
    setIsSubmittingRemediation(true)
    try {
      await submitAuditRemediation(remediationTarget.id, {
        remediationResponse: remediationResponse.trim(),
        remediationBy: profile.name,
      })
      await createAuditLog({
        eventType: "Audit Remediation Submitted",
        description: `${profile.name} submitted remediation response for ${remediationTarget.reportNumber}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "Remediation Submitted",
        description: `${remediationTarget.reportNumber} is now queued for Internal Audit compliance sign-off.`,
      })
      setRemediationTarget(null)
      setRemediationResponse("")
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Submission Failed",
        description: error instanceof Error ? error.message : "Could not submit remediation.",
        variant: "destructive",
      })
    } finally {
      setIsSubmittingRemediation(false)
    }
  }

  const handleSignOff = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile || !signOffTarget) return
    setIsSigningOff(true)
    try {
      await signOffAuditException(signOffTarget.id, signOffDecision, {
        signOffBy: profile.name,
        signOffNotes: signOffNotes.trim() || null,
      })
      await createAuditLog({
        eventType: "Audit Compliance Sign-Off",
        description: `${profile.name} updated ${signOffTarget.reportNumber} to ${signOffDecision}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "Compliance Decision Saved",
        description: `${signOffTarget.reportNumber} is now marked as ${STATUS_META[signOffDecision].label}.`,
      })
      setSignOffTarget(null)
      setSignOffNotes("")
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Sign-Off Failed",
        description: error instanceof Error ? error.message : "Could not save compliance sign-off.",
        variant: "destructive",
      })
    } finally {
      setIsSigningOff(false)
    }
  }

  const handleExportCsv = () => {
    const header = [
      "Report #",
      "Title",
      "Category",
      "Severity",
      "Target Department",
      "Status",
      "Due Date",
      "Raised By",
      "Remediation By",
      "Compliance Sign-Off By",
    ]
    const rows = filtered.map((e) => [
      e.reportNumber,
      `"${e.title.replace(/"/g, '""')}"`,
      `"${e.category}"`,
      e.severity,
      `"${e.targetDepartment}"`,
      e.status,
      e.dueDate || "",
      `"${e.raisedByName}"`,
      `"${e.remediationBy || ""}"`,
      `"${e.complianceSignOffBy || ""}"`,
    ])
    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `ecg-audit-exceptions-${new Date().toISOString().split("T")[0]}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Open Findings</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={cn("text-2xl font-bold", counts.open > 0 ? "text-red-600" : "text-navy")}>
              {counts.open}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{counts.critical} high / critical priority</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Remediation Submitted</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={cn("text-2xl font-bold", counts.awaitingSignOff > 0 ? "text-amber-600" : "text-navy")}>
              {counts.awaitingSignOff}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">Awaiting audit sign-off</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Signed Off / Closed</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">{counts.signedOff}</div>
            <p className="text-xs text-muted-foreground mt-0.5">Verified compliant</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Reports</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-steel-blue">{counts.total}</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {displayScope ? `${displayScope} register` : "ECG-wide exception log"}
            </p>
          </CardContent>
        </Card>
      </div>

      {isAdminOversight && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Separation of Duties Control Active:</span> As System Administrator, you have
            read-only oversight of the ECG-wide audit register for logging and reference, and may submit remediation
            responses only for findings assigned to <strong>Information Technology (IT)</strong>. Raising new audit
            exceptions and recording <strong>Compliance Sign-Off</strong> are restricted exclusively to{" "}
            <strong>Internal Audit</strong>, the <strong>Independent CISO</strong>, and the{" "}
            <strong>Managing Director</strong>.
          </div>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <CardTitle className="text-navy flex items-center gap-2">
              <FileWarning className="h-5 w-5 text-steel-blue" />
              {canIssueAndSignOff
                ? "Internal Audit Exception Reports & Compliance Sign-Off"
                : isAdminOversight
                  ? "ECG-Wide Audit Exception Register (System Admin Oversight)"
                  : `${displayScope || "Department"} Audit Findings & Remediation`}
            </CardTitle>
            <CardDescription>
              {canIssueAndSignOff
                ? "Issue formal audit exception findings, review departmental remediation responses, and record compliance sign-off"
                : isAdminOversight
                  ? "Read-only compliance log across all departments (remediation enabled for IT findings; sign-off reserved for Internal Audit, CISO & MD)"
                  : deptScopeList.length > 1
                    ? "View and respond to formal Internal Audit findings assigned across all departments in your directorate"
                    : "Respond to formal Internal Audit findings assigned to your department with documented remediation"}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={isLoading}>
              <RefreshCw className={cn("h-4 w-4 mr-1.5", isLoading && "animate-spin")} />
              Refresh
            </Button>
            {(canIssueAndSignOff || isAdminOversight) && filtered.length > 0 && (
              <Button variant="outline" size="sm" onClick={handleExportCsv}>
                <Download className="h-4 w-4 mr-1.5" />
                Export CSV
              </Button>
            )}
            {canIssueAndSignOff && (
              <Button
                size="sm"
                className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="h-4 w-4 mr-1.5" />
                Raise Audit Exception
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
            <div className="flex flex-wrap gap-1.5">
              {["all", "open", "remediation_submitted", "signed_off", "closed"].map((st) => (
                <Button
                  key={st}
                  type="button"
                  size="sm"
                  variant={statusFilter === st ? "default" : "outline"}
                  className={statusFilter === st ? "bg-steel-blue text-white" : ""}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === "all" ? "All" : STATUS_META[st as AuditExceptionStatus].label}
                </Button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search AUD #, dept, finding..."
                className="pl-8 h-9"
              />
            </div>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Loading audit exception register...
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
              {displayScope
                ? `No audit exceptions are assigned to ${displayScope} for this filter.`
                : "No formal audit exception reports recorded yet."}
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((item) => {
                const statusInfo = STATUS_META[item.status]
                return (
                  <div key={item.id} className="rounded-lg border bg-white p-4 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-steel-blue">{item.reportNumber}</span>
                          <Badge variant="outline" className={statusInfo.badgeClass}>
                            {statusInfo.label}
                          </Badge>
                          <Badge variant="outline" className={SEVERITY_BADGES[item.severity]}>
                            {item.severity.toUpperCase()}
                          </Badge>
                          <Badge variant="outline" className="text-[11px]">
                            <Building2 className="h-3 w-3 mr-1" />
                            {item.targetDepartment}
                          </Badge>
                          <Badge variant="outline" className="text-[11px] bg-slate-50">
                            {item.category}
                          </Badge>
                        </div>
                        <p className="font-semibold text-sm text-navy">{item.title}</p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                          <span>Raised by {item.raisedByName}</span>
                          <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                          {item.dueDate && (
                            <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                              <Calendar className="h-3 w-3" />
                              Due {item.dueDate}
                            </span>
                          )}
                          {item.referenceId && (
                            <span className="font-mono">
                              Ref: {item.referenceType ? `${item.referenceType}/` : ""}
                              {item.referenceId}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!canIssueAndSignOff &&
                          (!isAdminOversight || departmentsMatch(item.targetDepartment, "Information Technology (IT)")) &&
                          (item.status === "open" || item.status === "remediation_submitted") && (
                            <Button
                              size="sm"
                              className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                              onClick={() => {
                                setRemediationTarget(item)
                                setRemediationResponse(item.remediationResponse || "")
                              }}
                            >
                              <Send className="h-3.5 w-3.5 mr-1.5" />
                              {item.remediationResponse ? "Update Remediation" : "Submit Remediation"}
                            </Button>
                          )}
                        {isAdminOversight &&
                          !departmentsMatch(item.targetDepartment, "Information Technology (IT)") &&
                          item.status !== "closed" && (
                            <Badge variant="outline" className="text-[11px] bg-slate-50 text-slate-600 border-slate-200">
                              Sign-off: Internal Audit / CISO
                            </Badge>
                          )}
                        {canIssueAndSignOff && item.status !== "closed" && (
                          <Button
                            size="sm"
                            className="bg-emerald-600 hover:bg-emerald-700 text-white"
                            onClick={() => {
                              setSignOffTarget(item)
                              setSignOffDecision(item.status === "signed_off" ? "closed" : "signed_off")
                              setSignOffNotes(item.complianceSignOffNotes || "")
                            }}
                          >
                            <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
                            Compliance Sign-Off
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-md bg-slate-50 border p-3 space-y-1.5">
                        <div>
                          <p className="font-semibold text-navy">Audit Finding</p>
                          <p className="text-slate-700">{item.findingSummary}</p>
                        </div>
                        <div className="border-t pt-1.5">
                          <p className="font-semibold text-navy">Recommended Control / Action</p>
                          <p className="text-slate-700">{item.recommendation}</p>
                        </div>
                      </div>

                      <div className="rounded-md bg-blue-50/40 border border-blue-100 p-3 space-y-1.5">
                        <div>
                          <p className="font-semibold text-navy">Department Remediation Response</p>
                          {item.remediationResponse ? (
                            <>
                              <p className="text-slate-700">{item.remediationResponse}</p>
                              <p className="text-[11px] text-muted-foreground mt-0.5">
                                By {item.remediationBy}
                                {item.remediationAt ? ` · ${new Date(item.remediationAt).toLocaleDateString()}` : ""}
                              </p>
                            </>
                          ) : (
                            <p className="text-muted-foreground italic">
                              Awaiting remediation response from {item.targetDepartment}.
                            </p>
                          )}
                        </div>
                        {item.complianceSignOffBy && (
                          <div className="border-t border-blue-200 pt-1.5">
                            <p className="font-semibold text-emerald-800 flex items-center gap-1">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Compliance Sign-Off ({item.complianceSignOffBy})
                            </p>
                            {item.complianceSignOffNotes && (
                              <p className="text-slate-700">{item.complianceSignOffNotes}</p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Raise Audit Exception Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-navy">Raise Formal Audit Exception Report</DialogTitle>
            <DialogDescription>
              Log a compliance exception tied to an ECG department and track remediation through formal sign-off.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="audTitle">Exception Title</Label>
              <Input
                id="audTitle"
                placeholder="e.g., Unverified Field Clock-Out Without Supporting Work Order"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AUDIT_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Severity</Label>
                <Select value={severity} onValueChange={(v) => setSeverity(v as AuditExceptionSeverity)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="critical">Critical</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Target Department</Label>
                <Select value={targetDepartment} onValueChange={setTargetDepartment}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ECG_DEPARTMENTS.map((dept) => (
                      <SelectItem key={dept} value={dept}>
                        {dept}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label>Record Reference Type</Label>
                <Select value={referenceType} onValueChange={setReferenceType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="attendance">Attendance Record</SelectItem>
                    <SelectItem value="expense_claim">Expense Claim</SelectItem>
                    <SelectItem value="payroll">Payroll Batch</SelectItem>
                    <SelectItem value="work_order">Work Order</SelectItem>
                    <SelectItem value="user">User / Access Control</SelectItem>
                    <SelectItem value="general">General Control</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="audRefId">Reference ID / Ticket # (Optional)</Label>
                <Input
                  id="audRefId"
                  placeholder="e.g., CLM-202612-4012"
                  value={referenceId}
                  onChange={(e) => setReferenceId(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="audDue">Remediation Due Date</Label>
                <Input id="audDue" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="audFinding">Finding Summary &amp; Evidence</Label>
              <Textarea
                id="audFinding"
                rows={3}
                placeholder="Summarize the control deviation, affected dates/records, and observed impact..."
                value={findingSummary}
                onChange={(e) => setFindingSummary(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="audRec">Audit Recommendation</Label>
              <Textarea
                id="audRec"
                rows={3}
                placeholder="Specify the corrective action required from the department head..."
                value={recommendation}
                onChange={(e) => setRecommendation(e.target.value)}
                required
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isCreating} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                {isCreating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Issue Exception Report
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Department Remediation Dialog */}
      <Dialog open={Boolean(remediationTarget)} onOpenChange={(open) => !open && setRemediationTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy">Submit Departmental Remediation</DialogTitle>
            <DialogDescription>
              {remediationTarget?.reportNumber} · {remediationTarget?.title}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitRemediation} className="space-y-4">
            <div className="rounded-md bg-slate-50 border p-3 text-xs text-slate-700">
              <p className="font-semibold text-navy mb-1">Audit Recommendation:</p>
              <p>{remediationTarget?.recommendation}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="remResp">Corrective Action Taken</Label>
              <Textarea
                id="remResp"
                rows={4}
                placeholder="Document the corrective steps completed, supporting evidence, or control updates..."
                value={remediationResponse}
                onChange={(e) => setRemediationResponse(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRemediationTarget(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingRemediation}
                className="bg-steel-blue hover:bg-steel-blue/90 text-white"
              >
                {isSubmittingRemediation ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Submit for Audit Sign-Off
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Compliance Sign-Off Dialog */}
      <Dialog open={Boolean(signOffTarget)} onOpenChange={(open) => !open && setSignOffTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy">Internal Audit Compliance Sign-Off</DialogTitle>
            <DialogDescription>
              {signOffTarget?.reportNumber} · {signOffTarget?.targetDepartment}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSignOff} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Compliance Decision</Label>
              <Select
                value={signOffDecision}
                onValueChange={(v) => setSignOffDecision(v as "signed_off" | "closed" | "open")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="signed_off">Compliance Signed Off (Verified)</SelectItem>
                  <SelectItem value="closed">Close Audit Exception</SelectItem>
                  <SelectItem value="open">Re-Open Finding (Insufficient Remediation)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="soNotes">Audit Verification / Sign-Off Notes</Label>
              <Textarea
                id="soNotes"
                rows={4}
                placeholder="Record verification evidence, follow-up scope, or reason for re-opening..."
                value={signOffNotes}
                onChange={(e) => setSignOffNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSignOffTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSigningOff} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                {isSigningOff ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Record Sign-Off
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
