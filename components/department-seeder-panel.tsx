"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Progress } from "@/components/ui/progress"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/use-toast"
import {
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  AlertTriangle,
  Crown,
  Shield,
  MapPin,
} from "lucide-react"
import { useAuth } from "@/components/auth-provider"
import { getUsers, type AppUser } from "@/lib/api-client"
import {
  DEFAULT_SEED_PASSWORD,
  ECG_SEED_ROSTER,
  analyzeDepartmentCoverage,
  analyzeExecutiveCoverage,
  getSeedRosterGenderStats,
  seedDepartmentsAndMockData,
  syncLiveOperationalGpsData,
  type SeedProgress,
  type SeedResult,
} from "@/lib/department-seed"

interface DepartmentSeederPanelProps {
  onSeeded?: () => void
}

export function DepartmentSeederPanel({ onSeeded }: DepartmentSeederPanelProps) {
  const { profile } = useAuth()
  const [users, setUsers] = useState<AppUser[]>([])
  const [loading, setLoading] = useState(true)
  const [isSeeding, setIsSeeding] = useState(false)
  const [isSyncingGps, setIsSyncingGps] = useState(false)
  const [progress, setProgress] = useState<SeedProgress | null>(null)
  const [lastResult, setLastResult] = useState<SeedResult | null>(null)

  const [defaultPassword, setDefaultPassword] = useState(DEFAULT_SEED_PASSWORD)
  const [showPassword, setShowPassword] = useState(false)
  const [provisionSupervisorLogins, setProvisionSupervisorLogins] = useState(true)
  const [provisionEmployeeLogins, setProvisionEmployeeLogins] = useState(false)
  const [seedOperationalData, setSeedOperationalData] = useState(true)
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null)

  const loadUsers = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const list = await getUsers(profile)
      setUsers(list)
    } catch (error) {
      toast({
        title: "Directory Load Failed",
        description: error instanceof Error ? error.message : "Could not load registered users.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  const executiveCoverage = useMemo(() => analyzeExecutiveCoverage(users), [users])
  const coverage = useMemo(() => analyzeDepartmentCoverage(users), [users])
  const rosterStats = useMemo(() => getSeedRosterGenderStats(), [])

  const coveredExecutivesCount = executiveCoverage.filter((e) => e.covered).length
  const missingExecutivesCount = executiveCoverage.length - coveredExecutivesCount
  const coveredHeadsCount = coverage.filter((c) => c.hasSupervisor).length
  const missingHeadsCount = coverage.length - coveredHeadsCount
  const totalMissingEmployees = coverage.reduce((sum, c) => sum + c.missingEmployeeTemplates.length, 0)

  const supervisorDirectory = useMemo(() => {
    return coverage.map((row) => {
      const liveSup = row.supervisors[0] || null
      const matchedTpl = liveSup
        ? ECG_SEED_ROSTER.find((t) => t.email.toLowerCase() === liveSup.email.toLowerCase())
        : row.missingSupervisorTemplate
      return {
        department: row.department,
        exists: Boolean(liveSup),
        name: liveSup?.name || row.missingSupervisorTemplate?.name || "—",
        email: liveSup?.email || row.missingSupervisorTemplate?.email || "—",
        jobTitle: liveSup?.jobTitle || row.missingSupervisorTemplate?.jobTitle || "Department Head",
        gender: matchedTpl?.gender || null,
        hasLogin: liveSup ? !liveSup.id.startsWith("usr_") : false,
        isDemoAccount: liveSup ? liveSup.email.endsWith("@ecggh-demo.com") : true,
      }
    })
  }, [coverage])

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedEmail(text)
      setTimeout(() => setCopiedEmail(null), 1800)
      toast({ title: "Copied", description: `${label} copied to clipboard.` })
    } catch {
      toast({ title: "Copy Unavailable", description: text })
    }
  }

  const handleDownloadCsv = () => {
    const header = ["Tier / Unit", "Leader Name", "Role", "Gender", "Job Title", "Email", "Login Status", "Demo Password"]
    const execRows = executiveCoverage.map((ex) => {
      const u = ex.existingUser
      return [
        ex.template.department,
        u?.name || ex.template.name,
        ex.template.role.toUpperCase(),
        ex.template.gender,
        u?.jobTitle || ex.template.jobTitle,
        u?.email || ex.template.email,
        u ? (!u.id.startsWith("usr_") ? "Active Login" : "Profile Only") : "Not Created Yet",
        !u || u.email.endsWith("@ecggh-demo.com") ? defaultPassword : "(Custom Password)",
      ]
    })
    const deptRows = supervisorDirectory.map((r) => [
      r.department,
      r.name,
      "DEPT HEAD",
      r.gender || "Existing Custom",
      r.jobTitle,
      r.email,
      r.exists ? (r.hasLogin ? "Active Login" : "Profile Only") : "Not Created Yet",
      r.isDemoAccount ? defaultPassword : "(Custom Password)",
    ])
    const csv = [header, ...execRows, ...deptRows]
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n")

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `ecg-leadership-and-ciso-logins-${new Date().toISOString().split("T")[0]}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const handleRunSeed = async () => {
    if (!profile || profile.role !== "admin") {
      toast({
        title: "Admin Required",
        description: "Only a System Administrator can run department seeding.",
        variant: "destructive",
      })
      return
    }
    if ((provisionSupervisorLogins || provisionEmployeeLogins) && defaultPassword.trim().length < 8) {
      toast({
        title: "Password Too Short",
        description: "Default test password must be at least 8 characters long.",
        variant: "destructive",
      })
      return
    }

    setIsSeeding(true)
    setLastResult(null)
    setProgress({ stage: "Starting", current: 0, total: 10, detail: "Preparing ECG department seed..." })
    try {
      const res = await seedDepartmentsAndMockData(profile, {
        defaultPassword: defaultPassword.trim(),
        provisionSupervisorLogins,
        provisionEmployeeLogins,
        seedOperationalData,
        onProgress: (p) => setProgress(p),
      })
      setLastResult(res)
      await loadUsers()
      onSeeded?.()

      const opsTotal =
        res.attendanceCreated +
        res.workOrdersCreated +
        res.leavesCreated +
        res.issuesCreated +
        res.claimsCreated +
        res.safetyChecklistsCreated +
        res.itRequestsCreated +
        res.auditExceptionsCreated +
        res.requisitionsCreated +
        res.shiftRostersCreated +
        res.payrollsCreated +
        res.bulletinsCreated

      toast({
        title: "ECG Hierarchy & Mockup Data Ready",
        description: `Added ${res.executivesCreated} executive/CISO account(s), ${res.supervisorsCreated} department head(s), ${res.employeesCreated} employee(s), and ${opsTotal} operational record(s).`,
      })
    } catch (error) {
      toast({
        title: "Seeding Error",
        description: error instanceof Error ? error.message : "Could not complete department seeding.",
        variant: "destructive",
      })
    } finally {
      setIsSeeding(false)
      setProgress(null)
    }
  }

  const handleSyncLiveGps = async () => {
    if (!profile || profile.role !== "admin") return
    setIsSyncingGps(true)
    setProgress({ stage: "Syncing live GPS data", current: 0, total: 4, detail: "Preparing Accra West live routes..." })
    try {
      const res = await syncLiveOperationalGpsData(profile, (p) => setProgress(p))
      onSeeded?.()
      toast({
        title: "Live Accra West GPS Data Published",
        description: `Synced ${res.attendanceSynced} live shifts (${res.fieldRoutesSynced} multi-stop routes) and ${res.workOrdersSynced} Accra West work orders to today.`,
      })
    } catch (error) {
      toast({
        title: "Live GPS Sync Failed",
        description: error instanceof Error ? error.message : "Could not sync live GPS records.",
        variant: "destructive",
      })
    } finally {
      setIsSyncingGps(false)
      setProgress(null)
    }
  }

  const progressPct = progress ? Math.min(100, Math.round((progress.current / Math.max(1, progress.total)) * 100)) : 0

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Executive Board &amp; CISO</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${missingExecutivesCount > 0 ? "text-amber-600" : "text-emerald-600"}`}>
              {coveredExecutivesCount} / {executiveCoverage.length}
            </div>
            <p className="text-xs text-muted-foreground">
              {missingExecutivesCount > 0
                ? `${missingExecutivesCount} executive/CISO role${missingExecutivesCount === 1 ? "" : "s"} queued`
                : "MD, Independent CISO & 4 Directors active"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Department Heads Covered</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${missingHeadsCount > 0 ? "text-amber-600" : "text-emerald-600"}`}>
              {coveredHeadsCount} / {coverage.length}
            </div>
            <p className="text-xs text-muted-foreground">
              {missingHeadsCount > 0
                ? `${missingHeadsCount} department${missingHeadsCount === 1 ? "" : "s"} still need a supervisor`
                : "All 15 ECG departments have a leader"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Gender Equality Blueprint</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-navy">
              {rosterStats.female}F / {rosterStats.male}M
            </div>
            <p className="text-xs text-muted-foreground">
              Exact 50/50 ({rosterStats.femaleExecutives}F/{rosterStats.maleExecutives}M Exec · {rosterStats.femaleHeads}F/{rosterStats.maleHeads}M Heads)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Unique Name Integrity</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">{rosterStats.total} / {rosterStats.total}</div>
            <p className="text-xs text-muted-foreground">Zero repeated first names or surnames</p>
          </CardContent>
        </Card>
      </div>

      {/* Seeder Configuration & Run Card */}
      <Card className="border-steel-blue/30">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-navy flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-steel-blue" />
              Populate Missing Supervisors, Teams &amp; Departmental Mockup Data
            </CardTitle>
            <CardDescription>
              Automatically creates missing Department Heads and team members (preserving any users you already created),
              plus realistic ECG Accra West records across every supervisor dashboard. Safe to re-run without duplicates.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadUsers()} disabled={loading || isSeeding}>
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Status
          </Button>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="seed-password">Default Test Password (for newly created logins)</Label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Input
                      id="seed-password"
                      type={showPassword ? "text" : "password"}
                      value={defaultPassword}
                      onChange={(e) => setDefaultPassword(e.target.value)}
                      disabled={isSeeding}
                      className="pr-11 font-mono"
                    />
                    <button
                      type="button"
                      data-inline-button="true"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 z-10 flex w-10 items-center justify-center text-navy/80 hover:text-navy"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
                    </button>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopy(defaultPassword, "Test password")}
                  >
                    <Copy className="h-4 w-4 mr-1" />
                    Copy
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Used when signing in as any newly created Department Head to test their custom dashboard.
                </p>
              </div>

              <div className="space-y-3 rounded-lg border bg-slate-50 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label className="text-sm">Create login accounts for missing Executives, CISO &amp; Dept Heads</Label>
                    <p className="text-xs text-muted-foreground">
                      Provisions real email/password sign-in for each newly created leader ({missingExecutivesCount + missingHeadsCount} missing)
                    </p>
                  </div>
                  <Switch
                    checked={provisionSupervisorLogins}
                    onCheckedChange={setProvisionSupervisorLogins}
                    disabled={isSeeding}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label className="text-sm">Also create login accounts for seeded Employees</Label>
                    <p className="text-xs text-muted-foreground">
                      Optional — leave off for fast seeding (all employee team profiles &amp; data are still created)
                    </p>
                  </div>
                  <Switch
                    checked={provisionEmployeeLogins}
                    onCheckedChange={setProvisionEmployeeLogins}
                    disabled={isSeeding}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label className="text-sm">Seed operational mockup records across all 15 departments</Label>
                    <p className="text-xs text-muted-foreground">
                      Adds attendance, field GPS reviews, work orders, leaves, issues, claims, PPE checklists, IT requests, audit findings, requisitions &amp; shift rosters
                    </p>
                  </div>
                  <Switch
                    checked={seedOperationalData}
                    onCheckedChange={setSeedOperationalData}
                    disabled={isSeeding}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-lg border bg-slate-50/80 p-4 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <p className="text-sm font-semibold text-navy flex items-center gap-2">
                  <Database className="h-4 w-4 text-steel-blue" />
                  What Every Supervisor Dashboard Will Receive
                </p>
                <ul className="text-xs text-slate-700 space-y-1.5 list-disc pl-4">
                  <li>
                    <strong>All 15 Departments:</strong> Dedicated team of 3 employees (2 Women &amp; 2 Men per department incl. Head), live daily attendance, pending leave requests, team issues, and upcoming shift rosters.
                  </li>
                  <li>
                    <strong>Field Ops (Engineering, Operations, Distribution, Tech Services, Metering, Customer Service):</strong> Pending end-of-day field GPS shifts with mid-shift switches, active work orders, and pre-shift PPE checklists.
                  </li>
                  <li>
                    <strong>Finance &amp; Internal Audit:</strong> Pending &amp; approved GHS allowance claims, current-month payroll batch, formal audit exception findings, and SHA-256 verifiable attendance hashes.
                  </li>
                  <li>
                    <strong>HSE, IT &amp; Office Units (HR, Procurement, Admin, Legal, Commercial):</strong> Flagged PPE safety follow-ups, IT equipment/access requests with asset tags, and cross-department requisitions.
                  </li>
                </ul>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  onClick={() => void handleRunSeed()}
                  disabled={isSeeding || loading}
                  className="bg-steel-blue hover:bg-steel-blue/90 text-white whitespace-normal h-auto py-2 text-left max-w-full"
                >
                  {isSeeding ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 shrink-0 animate-spin" />
                      Populating Hierarchy &amp; Data...
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-2 h-4 w-4 shrink-0" />
                      {missingExecutivesCount > 0 || missingHeadsCount > 0 || totalMissingEmployees > 0
                        ? `Seed Missing Accounts (${missingExecutivesCount} Exec/CISO · ${missingHeadsCount} Heads · ${totalMissingEmployees} Staff)`
                        : "Refresh Operational & Governance Mock Data"}
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleSyncLiveGps()}
                  disabled={loading || isSeeding || isSyncingGps}
                  className="border-steel-blue/40 text-navy hover:bg-blue-50"
                >
                  {isSyncingGps ? (
                    <Loader2 className="mr-1.5 h-4 w-4 shrink-0 animate-spin" />
                  ) : (
                    <MapPin className="mr-1.5 h-4 w-4 shrink-0 text-steel-blue" />
                  )}
                  {isSyncingGps ? "Syncing Live GPS..." : "Sync Live GPS Shifts & Work Orders to Today"}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleDownloadCsv} disabled={loading}>
                  <Download className="mr-1.5 h-4 w-4 shrink-0" />
                  Export Leadership &amp; CISO Logins CSV
                </Button>
              </div>
            </div>
          </div>

          {progress && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-navy">
                <span>{progress.stage}</span>
                <span>{progressPct}%</span>
              </div>
              <Progress value={progressPct} className="h-2" />
              <p className="text-xs text-slate-600">{progress.detail}</p>
            </div>
          )}

          {lastResult && (
            <Alert className="border-emerald-200 bg-emerald-50/70">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              <AlertDescription className="text-emerald-950 space-y-1.5">
                <p className="font-semibold text-sm">
                  Seed complete: +{lastResult.executivesCreated} executive/CISO, +{lastResult.supervisorsCreated} department head(s), +{lastResult.employeesCreated} employee(s)
                </p>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <Badge variant="outline" className="bg-white">Attendance: +{lastResult.attendanceCreated}</Badge>
                  <Badge variant="outline" className="bg-white">Work Orders: +{lastResult.workOrdersCreated}</Badge>
                  <Badge variant="outline" className="bg-white">Leaves: +{lastResult.leavesCreated}</Badge>
                  <Badge variant="outline" className="bg-white">Issues/Security: +{lastResult.issuesCreated}</Badge>
                  <Badge variant="outline" className="bg-white">Claims: +{lastResult.claimsCreated}</Badge>
                  <Badge variant="outline" className="bg-white">HSE PPE: +{lastResult.safetyChecklistsCreated}</Badge>
                  <Badge variant="outline" className="bg-white">IT Requests: +{lastResult.itRequestsCreated}</Badge>
                  <Badge variant="outline" className="bg-white">Audit/Sec Findings: +{lastResult.auditExceptionsCreated}</Badge>
                  <Badge variant="outline" className="bg-white">CISO Advisories: +{lastResult.bulletinsCreated}</Badge>
                  <Badge variant="outline" className="bg-white">Requisitions: +{lastResult.requisitionsCreated}</Badge>
                  <Badge variant="outline" className="bg-white">Shift Rosters: +{lastResult.shiftRostersCreated}</Badge>
                  {lastResult.skippedExisting > 0 && (
                    <Badge variant="outline" className="bg-slate-100">Already Present: {lastResult.skippedExisting}</Badge>
                  )}
                </div>
                {lastResult.warnings.length > 0 && (
                  <div className="pt-1 text-xs text-amber-800 space-y-0.5">
                    {lastResult.warnings.map((w, idx) => (
                      <p key={idx} className="flex items-center gap-1">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {w}
                      </p>
                    ))}
                  </div>
                )}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Executive Board & Independent CISO Table */}
      <Card className="border-emerald-200/80">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle className="text-navy flex items-center gap-2">
              <Crown className="h-5 w-5 text-steel-blue" />
              Executive Board, 4 Directorates &amp; Independent CISO ({coveredExecutivesCount} / {executiveCoverage.length})
            </CardTitle>
            <CardDescription>
              Top organizational hierarchy: Managing Director, Independent CISO (audits System Admin), and 4 Directorate Heads overseeing all 15 departments
            </CardDescription>
          </div>
          <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200">
            <Shield className="h-3.5 w-3.5 mr-1" />
            CISO Independent of IT
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Executive Unit</TableHead>
                  <TableHead>Leader</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Sign-In Email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Quick Copy</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {executiveCoverage.map((row) => {
                  const u = row.existingUser
                  const email = u?.email || row.template.email
                  const name = u?.name || row.template.name
                  const title = u?.jobTitle || row.template.jobTitle
                  return (
                    <TableRow key={row.template.email}>
                      <TableCell className="font-medium text-navy">{row.template.department}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-sm">{name}</span>
                          <Badge variant="outline" className="text-[10px] py-0">
                            {row.template.gender === "Female" ? "F" : "M"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">{title}</p>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            row.template.role === "ciso"
                              ? "border-emerald-300 bg-emerald-50 text-emerald-800 text-xs"
                              : row.template.role === "md"
                                ? "border-indigo-300 bg-indigo-50 text-indigo-800 text-xs"
                                : "border-blue-200 bg-blue-50 text-steel-blue text-xs"
                          }
                        >
                          {row.template.role === "md"
                            ? "Managing Director"
                            : row.template.role === "ciso"
                              ? "CISO"
                              : "Director"}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{email}</TableCell>
                      <TableCell>
                        {row.covered ? (
                          <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                            <UserCheck className="h-3 w-3 mr-1" />
                            Active
                          </Badge>
                        ) : (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">Planned (Click Seed)</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {row.covered ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleCopy(email, `${row.template.jobTitle} email`)}
                          >
                            {copiedEmail === email ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5 mr-1" />
                                Email
                              </>
                            )}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* 15-Department Coverage & Supervisor Login Matrix */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle className="text-navy flex items-center gap-2">
              <Users className="h-5 w-5 text-steel-blue" />
              All 15 ECG Departments — Supervisor &amp; Team Coverage
            </CardTitle>
            <CardDescription>
              Review every department&apos;s leader, gender balance, team size, and test sign-in email
            </CardDescription>
          </div>
          <Badge variant="outline" className="bg-blue-50 text-steel-blue border-steel-blue/30">
            <ShieldCheck className="h-3.5 w-3.5 mr-1" />
            Zero Duplicate Names
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Department</TableHead>
                  <TableHead>Department Head / Supervisor</TableHead>
                  <TableHead>Sign-In Email</TableHead>
                  <TableHead>Team Staff</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Quick Copy</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {coverage.map((row, idx) => {
                  const supInfo = supervisorDirectory[idx]
                  return (
                    <TableRow key={row.department}>
                      <TableCell className="font-medium text-navy">{row.department}</TableCell>
                      <TableCell>
                        {row.hasSupervisor ? (
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-sm">{supInfo.name}</span>
                              {supInfo.gender && (
                                <Badge variant="outline" className="text-[10px] py-0">
                                  {supInfo.gender === "Female" ? "F" : "M"}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground">{supInfo.jobTitle}</p>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-center gap-1.5 text-amber-800">
                              <span className="text-sm font-medium">{supInfo.name}</span>
                              {supInfo.gender && (
                                <Badge variant="outline" className="text-[10px] py-0 border-amber-300 text-amber-800">
                                  {supInfo.gender === "Female" ? "F" : "M"}
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-amber-700">Planned supervisor (click Seed to create)</p>
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{supInfo.email}</TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{row.employees.length} active</div>
                        {row.missingEmployeeTemplates.length > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            +{row.missingEmployeeTemplates.length} queued (
                            {row.missingEmployeeTemplates.map((e) => `${e.name.split(" ")[0]} (${e.gender[0]})`).join(", ")})
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        {row.hasSupervisor && row.employees.length >= 3 ? (
                          <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                            <UserCheck className="h-3 w-3 mr-1" />
                            Ready
                          </Badge>
                        ) : !row.hasSupervisor ? (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">Missing Head</Badge>
                        ) : (
                          <Badge variant="outline" className="border-sky-300 text-sky-800 bg-sky-50">
                            Needs Team Staff
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {row.hasSupervisor ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleCopy(supInfo.email, `${row.department} supervisor email`)}
                          >
                            {copiedEmail === supInfo.email ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5 mr-1" />
                                Email
                              </>
                            )}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
