"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import {
  Download,
  Save,
  Check,
  ShieldCheck,
  ShieldAlert,
  Lock,
  FileText,
  RefreshCw,
  Settings2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/use-toast"
import { Toaster } from "@/components/ui/toaster"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { PayrollViewer } from "./payroll-viewer"
import { TotpPayrollModal } from "./totp-payroll-modal"
import {
  getUsers,
  getAttendanceRecords,
  getLeaveApplications,
  getPayrolls,
  savePayroll,
  createAuditLog,
  getSettings,
  type PayrollRecord,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import type { PayrollTotpEnrollment } from "@/lib/totp-types"

interface ComputedPayrollRow {
  id: string
  name: string
  department: string
  workingDays: string
  overtime: number
  leave: number
  basicSalary: number
  overtimeAmount: number
  deductions: number
  grossSalary: number
}

interface PendingProtectedAction {
  label: string
  run: () => void | Promise<void>
}

export function PayrollManagement() {
  const { profile } = useAuth()
  const [month, setMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
  })
  const [department, setDepartment] = useState("all")
  const [rows, setRows] = useState<ComputedPayrollRow[]>([])
  const [savedPayrolls, setSavedPayrolls] = useState<PayrollRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isFinalizing, setIsFinalizing] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [payrollStatus, setPayrollStatus] = useState<"draft" | "finalized" | "processed">("draft")

  // Live Authenticator 2FA (RFC 6238 TOTP) state
  const [totpEnrollment, setTotpEnrollment] = useState<PayrollTotpEnrollment | null>(null)
  const [totpLoading, setTotpLoading] = useState(true)
  const [verifiedUntilMs, setVerifiedUntilMs] = useState<number>(0)
  const [nowTick, setNowTick] = useState<number>(() => Date.now())
  const [totpModalOpen, setTotpModalOpen] = useState(false)
  const [totpModalMode, setTotpModalMode] = useState<"verify" | "manage">("verify")
  const [pendingActionLabel, setPendingActionLabel] = useState<string | undefined>(undefined)
  const pendingActionRef = useRef<PendingProtectedAction | null>(null)

  // Secure Payroll Viewer dialog state
  const [showPayrollViewer, setShowPayrollViewer] = useState(false)
  const [viewerPayrollData, setViewerPayrollData] = useState<{
    month: string
    department: string
    generatedDate: string
    employees: ComputedPayrollRow[]
    summary: {
      totalEmployees: number
      totalBasicSalary: number
      totalOvertimeAmount: number
      totalDeductions: number
      totalGrossSalary: number
    }
  } | null>(null)
  const [viewerPayrollMeta, setViewerPayrollMeta] = useState<{
    month: string
    department: string
    generatedDate: string
    authorizedBy: string
  } | null>(null)

  const loadTotpEnrollment = useCallback(async () => {
    if (!profile?.uid) return
    setTotpLoading(true)
    try {
      const userSettings = await getSettings<{ payrollTotp?: PayrollTotpEnrollment | null }>(
        `user_${profile.uid}`,
        { payrollTotp: null },
      )
      const saved = userSettings.payrollTotp
      if (saved && saved.version === 1 && typeof saved.encryptedSecret === "string") {
        setTotpEnrollment(saved)
      } else {
        setTotpEnrollment(null)
      }
    } catch {
      setTotpEnrollment(null)
    } finally {
      setTotpLoading(false)
    }
  }, [profile?.uid])

  const loadPayrollInputs = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const [userList, attRes, leaveRes, existingRuns] = await Promise.all([
        getUsers(profile),
        getAttendanceRecords({ allUsers: true }),
        getLeaveApplications({ allUsers: true }),
        getPayrolls(),
      ])

      setSavedPayrolls(existingRuns)

      const computed: ComputedPayrollRow[] = userList.map((u) => {
        const userAtt = attRes.records.filter(
          (r) => (r.userId === u.uid || r.userId === u.id) && r.date.startsWith(month),
        )
        const workedDays = new Set(userAtt.map((r) => r.date)).size
        const overtimeHours = Math.round(userAtt.reduce((sum, r) => sum + (r.overtime || 0), 0) / 3600)
        const approvedLeaveDays = leaveRes.applications
          .filter((l) => (l.userId === u.uid || l.userId === u.id) && l.status === "approved")
          .reduce((sum, l) => sum + (l.days || 0), 0)

        const basicSalary =
          u.role === "admin" ? 5500 : u.role === "hr" ? 4800 : u.role === "supervisor" ? 4500 : 4000
        const overtimeAmount = overtimeHours * 50
        const deductions = 0
        const grossSalary = basicSalary + overtimeAmount - deductions

        return {
          id: u.id,
          name: u.name,
          department: u.department,
          workingDays: `${workedDays}/22`,
          overtime: overtimeHours,
          leave: approvedLeaveDays,
          basicSalary,
          overtimeAmount,
          deductions,
          grossSalary,
        }
      })

      setRows(computed)
    } catch (error) {
      console.error("Failed to load payroll data:", error)
    } finally {
      setLoading(false)
    }
  }, [profile, month])

  useEffect(() => {
    void loadPayrollInputs()
    void loadTotpEnrollment()
  }, [loadPayrollInputs, loadTotpEnrollment])

  // Refresh remaining 2FA session countdown every 15 seconds while unlocked
  useEffect(() => {
    if (verifiedUntilMs <= Date.now()) return
    const interval = setInterval(() => {
      setNowTick(Date.now())
    }, 15000)
    return () => clearInterval(interval)
  }, [verifiedUntilMs])

  const isSessionVerified = Boolean(totpEnrollment) && verifiedUntilMs > nowTick
  const sessionMinutesLeft = isSessionVerified
    ? Math.max(1, Math.ceil((verifiedUntilMs - nowTick) / 60000))
    : 0

  const require2FA = (actionLabel: string, run: () => void | Promise<void>) => {
    if (isSessionVerified) {
      void run()
      return
    }
    pendingActionRef.current = { label: actionLabel, run }
    setPendingActionLabel(actionLabel)
    setTotpModalMode("verify")
    setTotpModalOpen(true)
  }

  const handleTotpVerified = (verifiedUntilIso: string, method: "totp" | "recovery") => {
    const parsedMs = Date.parse(verifiedUntilIso)
    const targetMs = Number.isFinite(parsedMs) ? parsedMs : Date.now() + 15 * 60 * 1000
    setVerifiedUntilMs(targetMs)
    setNowTick(Date.now())

    toast({
      title: "Authenticator 2FA Verified",
      description:
        method === "recovery"
          ? "Verified with a single-use backup code. Payroll actions are unlocked for 15 minutes."
          : "Payroll actions are unlocked for the next 15 minutes.",
    })

    const queued = pendingActionRef.current
    pendingActionRef.current = null
    setPendingActionLabel(undefined)
    if (queued) {
      void queued.run()
    }
  }

  const handleLock2FASession = () => {
    setVerifiedUntilMs(0)
    pendingActionRef.current = null
    setPendingActionLabel(undefined)
    toast({
      title: "Payroll Session Locked",
      description: "Your next sensitive payroll action will require a fresh Authenticator code.",
    })
  }

  const handleEnrollmentChange = (next: PayrollTotpEnrollment | null) => {
    setTotpEnrollment(next)
    if (!next) {
      setVerifiedUntilMs(0)
    }
  }

  const departments = Array.from(new Set(rows.map((r) => r.department).filter(Boolean)))
  const filteredData =
    department === "all"
      ? rows
      : rows.filter((item) => item.department.toLowerCase() === department.toLowerCase())

  const totalBasicSalary = filteredData.reduce((sum, item) => sum + item.basicSalary, 0)
  const totalOvertimeAmount = filteredData.reduce((sum, item) => sum + item.overtimeAmount, 0)
  const totalDeductions = filteredData.reduce((sum, item) => sum + item.deductions, 0)
  const totalGrossSalary = filteredData.reduce((sum, item) => sum + item.grossSalary, 0)

  const executeExportPayroll = async () => {
    setIsExporting(true)
    try {
      let csv =
        "Employee,Department,Working Days,Overtime (hrs),Leave Days,Basic Salary (GHS),Overtime (GHS),Deductions (GHS),Gross Salary (GHS)\n"
      filteredData.forEach((employee) => {
        csv += `"${employee.name}","${employee.department}","${employee.workingDays}","${employee.overtime}","${employee.leave}","${employee.basicSalary.toFixed(2)}","${employee.overtimeAmount.toFixed(2)}","${employee.deductions.toFixed(2)}","${employee.grossSalary.toFixed(2)}"\n`
      })

      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.setAttribute("href", url)
      link.setAttribute("download", `payroll_${month}_${department}.csv`)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)

      await createAuditLog({
        eventType: "Payroll Export",
        description: `Exported 2FA-authorized payroll CSV for ${month} (${department}) totaling GHS ${totalGrossSalary.toFixed(2)}`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      toast({
        title: "Export Complete",
        description: `Payroll data for ${month} has been exported.`,
      })
    } finally {
      setIsExporting(false)
    }
  }

  const persistPayrollStatus = async (status: "draft" | "finalized" | "processed") => {
    const saved = await savePayroll({
      month,
      department,
      status,
      totalAmount: totalGrossSalary,
      employeeCount: filteredData.length,
    })
    setSavedPayrolls((prev) => [saved, ...prev])
    setPayrollStatus(status)
    await createAuditLog({
      eventType: "Payroll",
      description: `Saved ${status} payroll for ${month} (${department}) — ${filteredData.length} staff, GHS ${totalGrossSalary.toFixed(2)}${status !== "draft" ? " (2FA authorized)" : ""}`,
      userRole: profile?.role,
      userName: profile?.name,
      userEmail: profile?.email,
    }).catch(() => {})
  }

  const handleSaveDraft = async () => {
    setIsSaving(true)
    try {
      await persistPayrollStatus("draft")
      toast({ title: "Draft Saved", description: `Payroll draft for ${month} saved to database.` })
    } catch (error) {
      toast({
        title: "Save Failed",
        description: error instanceof Error ? error.message : "Could not save draft.",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  const executeFinalizePayroll = async () => {
    setIsFinalizing(true)
    try {
      await persistPayrollStatus("finalized")
      toast({ title: "Payroll Finalized", description: `Payroll for ${month} has been finalized.` })
    } catch (error) {
      toast({
        title: "Finalize Failed",
        description: error instanceof Error ? error.message : "Could not finalize payroll.",
        variant: "destructive",
      })
    } finally {
      setIsFinalizing(false)
    }
  }

  const executeProcessPayroll = async () => {
    setIsProcessing(true)
    try {
      await persistPayrollStatus("processed")
      toast({ title: "Payroll Processed", description: `Payroll for ${month} recorded as processed.` })
    } catch (error) {
      toast({
        title: "Processing Failed",
        description: error instanceof Error ? error.message : "Could not process payroll.",
        variant: "destructive",
      })
    } finally {
      setIsProcessing(false)
    }
  }

  const executeOpenSecureViewer = async () => {
    const generatedDate = new Date().toISOString()
    setViewerPayrollData({
      month,
      department,
      generatedDate,
      employees: filteredData,
      summary: {
        totalEmployees: filteredData.length,
        totalBasicSalary,
        totalOvertimeAmount,
        totalDeductions,
        totalGrossSalary,
      },
    })
    setViewerPayrollMeta({
      month,
      department,
      generatedDate,
      authorizedBy: profile?.email || "Authenticated Officer",
    })
    setShowPayrollViewer(true)

    await createAuditLog({
      eventType: "Payroll Secure Access",
      description: `Opened 2FA-verified payroll statement for ${month} (${department}) — ${filteredData.length} staff, GHS ${totalGrossSalary.toFixed(2)}.`,
      userRole: profile?.role,
      userName: profile?.name,
      userEmail: profile?.email,
    }).catch(() => {})
  }

  return (
    <Card className="border-steel-blue">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-navy">Payroll Management</CardTitle>
          <CardDescription>
            Compute and record employee payroll directly from database attendance &amp; leave (protected by Authenticator App 2FA)
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!totpLoading && (
            <>
              {isSessionVerified ? (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-green-200 bg-green-50 px-2.5 py-1 text-xs font-semibold text-green-700">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    2FA Unlocked ({sessionMinutesLeft}m)
                  </span>
                  <Button variant="outline" size="sm" onClick={handleLock2FASession}>
                    <Lock className="mr-1.5 h-3.5 w-3.5" />
                    Lock
                  </Button>
                </>
              ) : totpEnrollment ? (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-navy">
                  <ShieldCheck className="h-3.5 w-3.5 text-steel-blue" />
                  Authenticator 2FA Active
                </span>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  onClick={() => {
                    pendingActionRef.current = null
                    setPendingActionLabel(undefined)
                    setTotpModalMode("manage")
                    setTotpModalOpen(true)
                  }}
                >
                  <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
                  Set Up 2FA
                </Button>
              )}

              {totpEnrollment && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    pendingActionRef.current = null
                    setPendingActionLabel(undefined)
                    setTotpModalMode("manage")
                    setTotpModalOpen(true)
                  }}
                >
                  <Settings2 className="mr-1.5 h-3.5 w-3.5" />
                  Manage 2FA
                </Button>
              )}
            </>
          )}
          <Button variant="outline" size="icon" onClick={() => void loadPayrollInputs()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        <div className="space-y-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row">
              <div>
                <label className="text-sm font-medium mb-1 block">Month</label>
                <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-[180px]" />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Department</label>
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
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => require2FA(`Export Payroll CSV (${month})`, executeExportPayroll)}
                disabled={isExporting || filteredData.length === 0}
              >
                <Download className="mr-2 h-4 w-4" />
                {isExporting ? "Exporting..." : "Export CSV"}
              </Button>
              <Button
                className="bg-steel-blue hover:bg-steel-blue/90"
                onClick={() => require2FA(`Process Payroll (${month})`, executeProcessPayroll)}
                disabled={isProcessing || filteredData.length === 0}
              >
                <ShieldCheck className="mr-2 h-4 w-4" />
                {isProcessing ? "Processing..." : "Process Payroll"}
              </Button>
            </div>
          </div>

          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Working Days</TableHead>
                  <TableHead>Overtime (hrs)</TableHead>
                  <TableHead>Leave Days</TableHead>
                  <TableHead>Basic Salary (GHS)</TableHead>
                  <TableHead>Overtime (GHS)</TableHead>
                  <TableHead>Deductions (GHS)</TableHead>
                  <TableHead className="text-right">Gross Salary (GHS)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={9} className="h-24 text-center text-muted-foreground">
                      Calculating payroll from database records...
                    </TableCell>
                  </TableRow>
                ) : filteredData.length > 0 ? (
                  filteredData.map((employee) => (
                    <TableRow key={employee.id}>
                      <TableCell className="font-medium">{employee.name}</TableCell>
                      <TableCell>{employee.department}</TableCell>
                      <TableCell>{employee.workingDays}</TableCell>
                      <TableCell>{employee.overtime}</TableCell>
                      <TableCell>{employee.leave}</TableCell>
                      <TableCell>₵{employee.basicSalary.toFixed(2)}</TableCell>
                      <TableCell>₵{employee.overtimeAmount.toFixed(2)}</TableCell>
                      <TableCell>₵{employee.deductions.toFixed(2)}</TableCell>
                      <TableCell className="text-right font-medium">₵{employee.grossSalary.toFixed(2)}</TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={9} className="h-24 text-center text-muted-foreground">
                      No staff records found for this filter.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
              {filteredData.length > 0 && (
                <TableBody className="bg-muted/50">
                  <TableRow>
                    <TableCell colSpan={5} className="font-bold text-right">
                      Totals:
                    </TableCell>
                    <TableCell className="font-bold">₵{totalBasicSalary.toFixed(2)}</TableCell>
                    <TableCell className="font-bold">₵{totalOvertimeAmount.toFixed(2)}</TableCell>
                    <TableCell className="font-bold">₵{totalDeductions.toFixed(2)}</TableCell>
                    <TableCell className="text-right font-bold">₵{totalGrossSalary.toFixed(2)}</TableCell>
                  </TableRow>
                </TableBody>
              )}
            </Table>
          </div>

          <div className="flex flex-wrap justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => void handleSaveDraft()}
              disabled={isSaving || filteredData.length === 0}
            >
              <Save className="mr-2 h-4 w-4" />
              {isSaving ? "Saving..." : "Save Draft"}
            </Button>
            <Button
              className="bg-steel-blue hover:bg-steel-blue/90"
              onClick={() => require2FA(`Finalize Payroll (${month})`, executeFinalizePayroll)}
              disabled={isFinalizing || filteredData.length === 0}
            >
              <Check className="mr-2 h-4 w-4" />
              {isFinalizing ? "Finalizing..." : "Finalize Payroll"}
            </Button>
            <Button
              className="bg-green-600 hover:bg-green-700"
              onClick={() => require2FA(`Open Secure Payroll View (${month})`, executeOpenSecureViewer)}
              disabled={filteredData.length === 0}
            >
              <FileText className="mr-2 h-4 w-4" />
              Secure Payroll View (2FA)
            </Button>
          </div>

          {savedPayrolls.length > 0 && (
            <div className="mt-4 rounded-md border p-4">
              <h3 className="text-sm font-semibold text-navy mb-2">Recent Saved Payroll Runs</h3>
              <div className="space-y-2 text-sm">
                {savedPayrolls.slice(0, 5).map((run) => (
                  <div key={run.id} className="flex items-center justify-between border-b pb-1.5 last:border-0">
                    <span>
                      {run.month} ({run.department}) — {run.employeeCount} staff
                    </span>
                    <span className="font-medium capitalize">
                      ₵{run.totalAmount.toFixed(2)} • {run.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {payrollStatus !== "draft" && (
            <div className="mt-4 rounded-md bg-green-100 p-3 text-green-800 text-sm">
              Payroll for {month} marked as <strong className="capitalize">{payrollStatus}</strong> and saved to database.
            </div>
          )}
        </div>
      </CardContent>

      <TotpPayrollModal
        open={totpModalOpen}
        onOpenChange={(open) => {
          setTotpModalOpen(open)
          if (!open) {
            pendingActionRef.current = null
            setPendingActionLabel(undefined)
          }
        }}
        mode={totpModalMode}
        actionLabel={pendingActionLabel}
        enrollment={totpEnrollment}
        onEnrollmentChange={handleEnrollmentChange}
        onVerified={handleTotpVerified}
      />

      <Dialog open={showPayrollViewer} onOpenChange={setShowPayrollViewer}>
        <DialogContent className="w-[96vw] max-w-6xl max-h-[90vh] p-0 overflow-hidden flex flex-col gap-0">
          {viewerPayrollData && viewerPayrollMeta && (
            <PayrollViewer
              payrollData={viewerPayrollData}
              payrollMeta={viewerPayrollMeta}
              onClose={() => setShowPayrollViewer(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Toaster />
    </Card>
  )
}
