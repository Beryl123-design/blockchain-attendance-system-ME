"use client"

import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Download, FileText, Lock, Search, Shield } from "lucide-react"

interface PayrollEmployeeRow {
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

interface PayrollViewerProps {
  payrollData: {
    employees: PayrollEmployeeRow[]
    summary: {
      totalEmployees: number
      totalBasicSalary: number
      totalOvertimeAmount: number
      totalDeductions: number
      totalGrossSalary: number
    }
  }
  payrollMeta: {
    month: string
    department: string
    generatedDate: string
    authorizedBy?: string
  }
  onClose: () => void
}

function formatGhs(amount: number): string {
  return `₵${amount.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function PayrollViewer({ payrollData, payrollMeta, onClose }: PayrollViewerProps) {
  const [isExporting, setIsExporting] = useState(false)
  const [accessedAt, setAccessedAt] = useState("")
  const [search, setSearch] = useState("")

  useEffect(() => {
    setAccessedAt(new Date().toLocaleString())
  }, [])

  const formatDate = (dateString: string) => new Date(dateString).toLocaleString()

  const visibleEmployees = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return payrollData.employees
    return payrollData.employees.filter(
      (emp) => emp.name.toLowerCase().includes(q) || emp.department.toLowerCase().includes(q),
    )
  }, [payrollData.employees, search])

  const visibleTotals = useMemo(() => {
    return visibleEmployees.reduce(
      (acc, emp) => ({
        basic: acc.basic + emp.basicSalary,
        overtime: acc.overtime + emp.overtimeAmount,
        deductions: acc.deductions + emp.deductions,
        gross: acc.gross + emp.grossSalary,
      }),
      { basic: 0, overtime: 0, deductions: 0, gross: 0 },
    )
  }, [visibleEmployees])

  const handleExport = () => {
    setIsExporting(true)

    try {
      let csv =
        "Employee,Department,Working Days,Overtime (hrs),Leave Days,Basic Salary (GHS),Overtime (GHS),Deductions (GHS),Gross Salary (GHS)\n"

      visibleEmployees.forEach((employee) => {
        csv += `"${employee.name}","${employee.department}","${employee.workingDays}","${employee.overtime}","${employee.leave}","${employee.basicSalary.toFixed(2)}","${employee.overtimeAmount.toFixed(2)}","${employee.deductions.toFixed(2)}","${employee.grossSalary.toFixed(2)}"\n`
      })

      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.setAttribute("href", url)
      link.setAttribute(
        "download",
        `payroll_${payrollMeta.month}_${payrollMeta.department}_${new Date().toISOString().split("T")[0]}.csv`,
      )
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error("Export error:", error)
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <div className="flex flex-col max-h-[90vh] w-full min-w-0 bg-white">
      {/* Compact Sticky Header */}
      <div className="shrink-0 border-b px-5 py-3.5 pr-12 bg-slate-50/70">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <DialogTitle className="flex items-center gap-2 text-base sm:text-lg font-semibold text-navy">
              <FileText className="h-4 w-4 text-steel-blue shrink-0" />
              Secure Payroll Statement — {payrollMeta.month}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-0.5">
              {accessedAt ? `Accessed ${accessedAt}` : "2FA Verified Session"} • Generated{" "}
              {formatDate(payrollMeta.generatedDate)}
            </DialogDescription>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-md border border-green-200 bg-green-50 px-2.5 py-1 text-xs font-semibold text-green-700">
            <Shield className="h-3.5 w-3.5" />
            2FA Verified Access
          </div>
        </div>

        {/* Compact KPI + Search Strip */}
        <div className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded border bg-white px-2.5 py-1 text-slate-700">
              <strong className="text-navy">Dept:</strong>{" "}
              {payrollMeta.department === "all"
                ? "All Departments"
                : payrollMeta.department.charAt(0).toUpperCase() + payrollMeta.department.slice(1)}
            </span>
            <span className="rounded border bg-white px-2.5 py-1 text-slate-700">
              <strong className="text-navy">Staff:</strong> {visibleEmployees.length}
              {search ? ` of ${payrollData.employees.length}` : ""}
            </span>
            <span className="rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-navy font-semibold tabular-nums">
              Total Gross: {formatGhs(visibleTotals.gross)}
            </span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter staff or department..."
              className="h-8 pl-8 text-xs bg-white"
            />
          </div>
        </div>
      </div>

      {/* Bounded Scrollable Table Area */}
      <div className="flex-1 min-h-0 overflow-auto px-5 py-3">
        <div className="rounded-md border overflow-x-auto">
          <Table className="w-full text-xs sm:text-sm">
            <TableHeader className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-sm">
              <TableRow>
                <TableHead className="py-2 px-3 whitespace-nowrap font-semibold text-navy">Employee</TableHead>
                <TableHead className="py-2 px-3 whitespace-nowrap font-semibold text-navy">Department</TableHead>
                <TableHead className="py-2 px-2.5 whitespace-nowrap text-center font-semibold text-navy">
                  Days
                </TableHead>
                <TableHead className="py-2 px-2.5 whitespace-nowrap text-center font-semibold text-navy">
                  OT (h)
                </TableHead>
                <TableHead className="py-2 px-2.5 whitespace-nowrap text-center font-semibold text-navy">
                  Leave
                </TableHead>
                <TableHead className="py-2 px-3 whitespace-nowrap text-right font-semibold text-navy">
                  Basic (GHS)
                </TableHead>
                <TableHead className="py-2 px-3 whitespace-nowrap text-right font-semibold text-navy">
                  Overtime
                </TableHead>
                <TableHead className="py-2 px-3 whitespace-nowrap text-right font-semibold text-navy">
                  Deductions
                </TableHead>
                <TableHead className="py-2 px-3 whitespace-nowrap text-right font-semibold text-navy">
                  Gross (GHS)
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleEmployees.length > 0 ? (
                visibleEmployees.map((employee) => (
                  <TableRow key={employee.id} className="hover:bg-slate-50/80">
                    <TableCell className="py-2 px-3 font-medium text-navy whitespace-nowrap">
                      {employee.name}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-slate-700 max-w-[180px] truncate" title={employee.department}>
                      {employee.department}
                    </TableCell>
                    <TableCell className="py-2 px-2.5 text-center tabular-nums whitespace-nowrap">
                      {employee.workingDays}
                    </TableCell>
                    <TableCell className="py-2 px-2.5 text-center tabular-nums whitespace-nowrap">
                      {employee.overtime}
                    </TableCell>
                    <TableCell className="py-2 px-2.5 text-center tabular-nums whitespace-nowrap">
                      {employee.leave}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {formatGhs(employee.basicSalary)}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {formatGhs(employee.overtimeAmount)}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {formatGhs(employee.deductions)}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-right font-semibold text-navy tabular-nums whitespace-nowrap">
                      {formatGhs(employee.grossSalary)}
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={9} className="h-20 text-center text-muted-foreground">
                    No staff match "{search}".
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
            {visibleEmployees.length > 0 && (
              <TableBody className="sticky bottom-0 z-10 bg-slate-100 border-t-2 border-slate-200">
                <TableRow>
                  <TableCell colSpan={5} className="py-2.5 px-3 font-bold text-right text-navy">
                    Totals ({visibleEmployees.length} staff):
                  </TableCell>
                  <TableCell className="py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                    {formatGhs(visibleTotals.basic)}
                  </TableCell>
                  <TableCell className="py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                    {formatGhs(visibleTotals.overtime)}
                  </TableCell>
                  <TableCell className="py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                    {formatGhs(visibleTotals.deductions)}
                  </TableCell>
                  <TableCell className="py-2.5 px-3 text-right font-bold text-navy tabular-nums whitespace-nowrap">
                    {formatGhs(visibleTotals.gross)}
                  </TableCell>
                </TableRow>
              </TableBody>
            )}
          </Table>
        </div>
      </div>

      {/* Compact Sticky Footer */}
      <div className="shrink-0 border-t bg-slate-50/70 px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-1.5">
          <Lock className="h-3.5 w-3.5 shrink-0 text-amber-700" />
          <span>Authorized via Authenticator App 2FA (TOTP) • Logged in Payroll Audit History</span>
        </div>

        <div className="flex items-center justify-end gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            size="sm"
            className="bg-steel-blue hover:bg-steel-blue/90"
            onClick={handleExport}
            disabled={isExporting || visibleEmployees.length === 0}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" />
            {isExporting ? "Exporting..." : "Export CSV"}
          </Button>
        </div>
      </div>
    </div>
  )
}
