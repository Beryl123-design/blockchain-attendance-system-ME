"use client"

import type React from "react"
import { useState } from "react"
import { AlertCircle, ShieldAlert, Building2, Wrench } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/use-toast"
import { createIssue, createAuditLog, type IssueRoutingTarget } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { normalizeDepartmentName } from "@/lib/departments"

interface IssueOption {
  value: string
  label: string
  routingTarget: IssueRoutingTarget
  defaultPriority: "low" | "medium" | "high"
}

const ISSUE_OPTIONS: IssueOption[] = [
  {
    value: "operational",
    label: "Operational Support",
    routingTarget: "department",
    defaultPriority: "medium",
  },
  {
    value: "missing",
    label: "Missing Attendance Record",
    routingTarget: "department",
    defaultPriority: "medium",
  },
  {
    value: "roster",
    label: "Shift / Roster Discrepancy",
    routingTarget: "department",
    defaultPriority: "medium",
  },
  {
    value: "safety",
    label: "Safety Hazard / Incident",
    routingTarget: "hse",
    defaultPriority: "high",
  },
  {
    value: "check-in",
    label: "Check-in System Error",
    routingTarget: "admin",
    defaultPriority: "high",
  },
  {
    value: "blockchain",
    label: "Blockchain Verification Failed",
    routingTarget: "admin",
    defaultPriority: "high",
  },
  {
    value: "location",
    label: "Location Verification Error",
    routingTarget: "admin",
    defaultPriority: "medium",
  },
  {
    value: "network",
    label: "System Access / Network Issue",
    routingTarget: "admin",
    defaultPriority: "high",
  },
  {
    value: "other",
    label: "Other Departmental Issue",
    routingTarget: "department",
    defaultPriority: "low",
  },
]

interface ReportIssueFormProps {
  onSubmitted?: () => void
}

export function ReportIssueForm({ onSubmitted }: ReportIssueFormProps = {}) {
  const { profile } = useAuth()
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formData, setFormData] = useState({
    issueType: "",
    description: "",
  })

  const userDepartment = normalizeDepartmentName(profile?.department) || "General"
  const selectedOption = ISSUE_OPTIONS.find((opt) => opt.value === formData.issueType) || null

  const getRoutingLabel = (target: IssueRoutingTarget) => {
    if (target === "hse") return "HSE Department Head"
    if (target === "admin") return "System Administrator / IT"
    return `${userDepartment} Department Head`
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedOption || !formData.description.trim()) {
      toast({
        title: "Missing Details",
        description: "Please select an issue type and describe the problem.",
        variant: "destructive",
      })
      return
    }

    setSubmitting(true)
    try {
      await createIssue({
        issueType: selectedOption.label,
        title: selectedOption.label,
        description: formData.description.trim(),
        priority: selectedOption.defaultPriority,
        reporterName: profile?.name,
        department: userDepartment,
        routingTarget: selectedOption.routingTarget,
      })

      const routedTo = getRoutingLabel(selectedOption.routingTarget)

      await createAuditLog({
        eventType: "Issue Reported",
        description: `${profile?.name || "Employee"} (${userDepartment}) reported "${selectedOption.label}" — routed to ${routedTo}`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      toast({
        title: "Issue Routed",
        description: `Your report has been routed to ${routedTo} and logged for system audit.`,
      })
      setFormData({ issueType: "", description: "" })
      setOpen(false)
      onSubmitted?.()
    } catch (error) {
      toast({
        title: "Submission Failed",
        description: error instanceof Error ? error.message : "Could not submit issue.",
        variant: "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <AlertCircle className="mr-2 h-4 w-4" />
          Report Issue
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Report an Issue</DialogTitle>
            <DialogDescription>
              Issues are automatically routed to your Department Head, HSE, or System Admin based on category.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="issueType">Issue Category</Label>
              <Select
                value={formData.issueType}
                onValueChange={(value) => setFormData((prev) => ({ ...prev, issueType: value }))}
              >
                <SelectTrigger id="issueType">
                  <SelectValue placeholder="Select issue type" />
                </SelectTrigger>
                <SelectContent>
                  {ISSUE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedOption && (
              <div
                className={`rounded-md border px-3 py-2 text-xs flex items-start gap-2 ${
                  selectedOption.routingTarget === "admin"
                    ? "bg-blue-50 border-blue-200 text-steel-blue"
                    : selectedOption.routingTarget === "hse"
                      ? "bg-amber-50 border-amber-200 text-amber-900"
                      : "bg-slate-50 border-slate-200 text-slate-700"
                }`}
              >
                {selectedOption.routingTarget === "admin" ? (
                  <Wrench className="h-4 w-4 shrink-0 mt-0.5" />
                ) : selectedOption.routingTarget === "hse" ? (
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <Building2 className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-medium">Routed to: {getRoutingLabel(selectedOption.routingTarget)}</p>
                  <p className="opacity-85 mt-0.5">
                    {selectedOption.routingTarget === "admin"
                      ? "Handled directly by System Administration / IT."
                      : selectedOption.routingTarget === "hse"
                        ? `Handled by HSE leadership and visible to ${userDepartment} Head. Logged in the system audit trail.`
                        : "Handled by your Department Head and recorded in the System Admin audit log for reference."}
                  </p>
                </div>
              </div>
            )}

            <div className="grid gap-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                placeholder="Please describe the issue in detail..."
                value={formData.description}
                onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                className="min-h-[100px]"
                required
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={submitting} className="bg-steel-blue hover:bg-steel-blue/90">
              {submitting ? "Submitting..." : "Submit Issue"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
