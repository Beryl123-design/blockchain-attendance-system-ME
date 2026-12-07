"use client"

import { useState, useEffect, useCallback } from "react"
import { Download, Save, Check, Mail, Shield, FileText, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/use-toast"
import { Toaster } from "@/components/ui/toaster"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { OTPEmailPreview } from "./otp-email-preview"
import { OTPVerification } from "./otp-verification"
import { PayrollViewer } from "./payroll-viewer"
import { storeOTP } from "@/lib/otp-service"
import {
  getUsers,
  getAttendanceRecords,
  getLeaveApplications,
  getPayrolls,
  savePayroll,
  createAuditLog,
  type AppUser,
  type PayrollRecord,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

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

const OTP_EXPIRY_MINUTES = 10

export function PayrollManagement() {
  const { profile } = useAuth()
  const [month, setMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
  })
  const [department, setDepartment] = useState("all")
  const [users, setUsers] = useState<AppUser[]>([])
  const [rows, setRows] = useState<ComputedPayrollRow[]>([])
  const [savedPayrolls, setSavedPayrolls] = useState<PayrollRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isFinalizing, setIsFinalizing] = useState(false)
  const [payrollStatus, setPayrollStatus] = useState<"draft" | "finalized" | "processed">("draft")
  const [showEmailDialog, setShowEmailDialog] = useState(false)
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([])
  const [emailSubject, setEmailSubject] = useState("")
  const [emailMessage, setEmailMessage] = useState("")

  const [showOtpPreview, setShowOtpPreview] = useState(false)
  const [showOtpVerification, setShowOtpVerification] = useState(false)
  const [showPayrollViewer, setShowPayrollViewer] = useState(false)
  const [currentOtp, setCurrentOtp] = useState("")
  const [currentRecipient, setCurrentRecipient] = useState<AppUser | null>(null)
  const [decryptedPayrollData, setDecryptedPayrollData] = useState<any>(null)
  const [payrollMetadata, setPayrollMetadata] = useState<any>(null)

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

      setUsers(userList)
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

        const basicSalary = u.role === "admin" ? 5500 : u.role === "hr" ? 4800 : u.role === "supervisor" ? 4500 : 4000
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
  }, [loadPayrollInputs])

  const departments = Array.from(new Set(rows.map((r) => r.department).filter(Boolean)))
  const filteredData =
    department === "all" ? rows : rows.filter((item) => item.department.toLowerCase() === department.toLowerCase())

  const totalBasicSalary = filteredData.reduce((sum, item) => sum + item.basicSalary, 0)
  const totalOvertimeAmount = filteredData.reduce((sum, item) => sum + item.overtimeAmount, 0)
  const totalDeductions = filteredData.reduce((sum, item) => sum + item.deductions, 0)
  const totalGrossSalary = filteredData.reduce((sum, item) => sum + item.grossSalary, 0)

  const handleExportPayroll = async () => {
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
        description: `Exported payroll CSV for ${month} (${department}) totaling GHS ${totalGrossSalary.toFixed(2)}`,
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
      description: `Saved ${status} payroll for ${month} (${department}) — ${filteredData.length} staff, GHS ${totalGrossSalary.toFixed(2)}`,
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

  const handleFinalizePayroll = async () => {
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

  const handleProcessPayroll = async () => {
    try {
      await persistPayrollStatus("processed")
      toast({ title: "Payroll Processed", description: `Payroll for ${month} recorded as processed.` })
    } catch (error) {
      toast({
        title: "Processing Failed",
        description: error instanceof Error ? error.message : "Could not process payroll.",
        variant: "destructive",
      })
    }
  }

  const handleEmailForward = () => {
    setShowEmailDialog(true)
    if (!emailSubject) {
      setEmailSubject(`Payroll Report for ${month} - ${department === "all" ? "All Departments" : department}`)
    }
    if (!emailMessage) {
      setEmailMessage(`Dear Finance Team,

Please review the payroll summary for ${month}${department !== "all" ? ` - ${department}` : ""}.
Total Employees: ${filteredData.length}
Total Gross Salary: GHS ${totalGrossSalary.toFixed(2)}

An OTP valid for ${OTP_EXPIRY_MINUTES} minutes is required to open the encrypted payroll view.`)
    }
  }

  const toggleRecipient = (id: string) => {
    setSelectedRecipients((prev) => (prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]))
  }

  const handleSendOTP = (recipientId: string) => {
    const recipient = users.find((u) => u.id === recipientId)
    if (!recipient) return

    const payrollDataForEmail = {
      month,
      department,
      generatedDate: new Date().toISOString(),
      employees: filteredData,
      summary: {
        totalEmployees: filteredData.length,
        totalBasicSalary,
        totalOvertimeAmount,
        totalDeductions,
        totalGrossSalary,
      },
    }

    const otp = storeOTP(recipient.id, payrollDataForEmail, {
      month,
      department,
      generatedDate: new Date().toISOString(),
      recipientEmail: recipient.email,
    })

    setCurrentOtp(otp)
    setCurrentRecipient(recipient)
    setShowEmailDialog(false)
    setShowOtpPreview(true)
  }

  const handleSendOTPEmail = async () => {
    if (!currentRecipient) return
    await createAuditLog({
      eventType: "Payroll OTP",
      description: `OTP (${currentOtp.substring(0, 2)}****) issued for ${currentRecipient.name} (${currentRecipient.email}) — ${month} (${department})`,
      userRole: profile?.role,
      userName: profile?.name,
      userEmail: profile?.email,
    }).catch(() => {})

    setShowOtpPreview(false)
    toast({
      title: "OTP Issued",
      description: `One-time passcode generated for ${currentRecipient.email}.`,
    })
    setShowOtpVerification(true)
  }

  const handleVerificationSuccess = async (payrollData: any, payrollMeta: any) => {
    setDecryptedPayrollData(payrollData)
    setPayrollMetadata(payrollMeta)
    setShowOtpVerification(false)
    setShowPayrollViewer(true)

    await createAuditLog({
      eventType: "Payroll OTP Verified",
      description: `Payroll data for ${month} (${department}) verified and accessed via OTP.`,
      userRole: profile?.role,
      userName: profile?.name,
      userEmail: profile?.email,
    }).catch(() => {})
  }

  return (
    <Card className="border-steel-blue">
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-navy">Payroll Management</CardTitle>
          <CardDescription>Compute and record employee payroll directly from database attendance &amp; leave</CardDescription>
        </div>
        <Button variant="outline" size="icon" onClick={() => void loadPayrollInputs()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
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
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void handleExportPayroll()} disabled={isExporting || filteredData.length === 0}>
                <Download className="mr-2 h-4 w-4" />
                {isExporting ? "Exporting..." : "Export"}
              </Button>
              <Button className="bg-steel-blue hover:bg-steel-blue/90" onClick={() => void handleProcessPayroll()} disabled={filteredData.length === 0}>
                Process Payroll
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
            <Button variant="outline" onClick={() => void handleSaveDraft()} disabled={isSaving || filteredData.length === 0}>
              <Save className="mr-2 h-4 w-4" />
              {isSaving ? "Saving..." : "Save Draft"}
            </Button>
            <Button
              className="bg-steel-blue hover:bg-steel-blue/90"
              onClick={() => void handleFinalizePayroll()}
              disabled={isFinalizing || filteredData.length === 0}
            >
              <Check className="mr-2 h-4 w-4" />
              {isFinalizing ? "Finalizing..." : "Finalize Payroll"}
            </Button>
            <Button
              className="bg-green-600 hover:bg-green-700"
              onClick={handleEmailForward}
              disabled={filteredData.length === 0}
            >
              <Mail className="mr-2 h-4 w-4" />
              Share via OTP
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

      <Dialog open={showEmailDialog} onOpenChange={setShowEmailDialog}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Share Payroll with Staff</DialogTitle>
            <DialogDescription>
              Select recipients from registered users. Each recipient receives a time-limited OTP.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="flex items-center bg-blue-50 p-3 rounded-md text-blue-800 text-sm">
              <Shield className="mr-2 h-4 w-4" />
              <span>OTPs expire after {OTP_EXPIRY_MINUTES} minutes and all sharing events are logged.</span>
            </div>

            <div>
              <Label>Recipients</Label>
              <div className="mt-2 rounded-md border p-4 max-h-[200px] overflow-y-auto">
                {users.map((staff) => (
                  <div key={staff.id} className="flex items-center space-x-2 mb-2">
                    <input
                      type="checkbox"
                      id={`recipient-${staff.id}`}
                      checked={selectedRecipients.includes(staff.id)}
                      onChange={() => toggleRecipient(staff.id)}
                      className="rounded"
                    />
                    <label htmlFor={`recipient-${staff.id}`} className="flex-1">
                      <div className="font-medium">{staff.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {staff.email} - {staff.jobTitle}
                      </div>
                    </label>
                    {selectedRecipients.includes(staff.id) && (
                      <Button variant="outline" size="sm" className="text-xs" onClick={() => handleSendOTP(staff.id)}>
                        <FileText className="mr-1 h-3 w-3" />
                        Send OTP
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <Label htmlFor="subject">Subject</Label>
              <Input id="subject" value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} className="mt-1" />
            </div>

            <div>
              <Label htmlFor="message">Message</Label>
              <Textarea id="message" value={emailMessage} onChange={(e) => setEmailMessage(e.target.value)} className="mt-1 min-h-[120px]" />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEmailDialog(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showOtpPreview} onOpenChange={setShowOtpPreview}>
        <DialogContent className="max-w-3xl p-0">
          {currentRecipient && (
            <OTPEmailPreview
              otp={currentOtp}
              recipientEmail={currentRecipient.email}
              payrollMeta={{ month, department }}
              expiryMinutes={OTP_EXPIRY_MINUTES}
              onClose={() => setShowOtpPreview(false)}
              onSend={() => void handleSendOTPEmail()}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showOtpVerification} onOpenChange={setShowOtpVerification}>
        <DialogContent className="max-w-3xl p-0">
          {currentRecipient && (
            <OTPVerification
              userId={currentRecipient.id}
              onVerificationSuccess={(data, meta) => void handleVerificationSuccess(data, meta)}
              onCancel={() => setShowOtpVerification(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showPayrollViewer} onOpenChange={setShowPayrollViewer}>
        <DialogContent className="max-w-5xl p-0">
          {decryptedPayrollData && payrollMetadata && (
            <PayrollViewer
              payrollData={decryptedPayrollData}
              payrollMeta={payrollMetadata}
              onClose={() => setShowPayrollViewer(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Toaster />
    </Card>
  )
}
