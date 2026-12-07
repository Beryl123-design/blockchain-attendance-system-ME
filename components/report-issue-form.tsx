"use client"

import type React from "react"
import { useState } from "react"
import { AlertCircle } from "lucide-react"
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
import { createIssue, createAuditLog } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

const issueTypeLabels: Record<string, string> = {
  "check-in": "Check-in Error",
  blockchain: "Blockchain Verification Failed",
  location: "Location Verification Error",
  missing: "Missing Attendance Record",
  other: "Other",
}

export function ReportIssueForm() {
  const { profile } = useAuth()
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formData, setFormData] = useState({
    issueType: "",
    description: "",
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.issueType || !formData.description.trim()) {
      toast({
        title: "Missing Details",
        description: "Please select an issue type and describe the problem.",
        variant: "destructive",
      })
      return
    }

    setSubmitting(true)
    try {
      const label = issueTypeLabels[formData.issueType] || formData.issueType
      await createIssue({
        issueType: label,
        title: label,
        description: formData.description.trim(),
        priority: "medium",
        reporterName: profile?.name,
        department: profile?.department,
      })

      await createAuditLog({
        eventType: "Issue Reported",
        description: `${profile?.name || "Employee"} reported: ${label}`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      toast({
        title: "Issue Reported",
        description: "Your issue has been submitted to administrators.",
      })
      setFormData({ issueType: "", description: "" })
      setOpen(false)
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
            <DialogDescription>Report any problems you&apos;re experiencing with the attendance system.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="issueType">Issue Type</Label>
              <Select
                value={formData.issueType}
                onValueChange={(value) => setFormData((prev) => ({ ...prev, issueType: value }))}
              >
                <SelectTrigger id="issueType">
                  <SelectValue placeholder="Select issue type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="check-in">Check-in Error</SelectItem>
                  <SelectItem value="blockchain">Blockchain Verification Failed</SelectItem>
                  <SelectItem value="location">Location Verification Error</SelectItem>
                  <SelectItem value="missing">Missing Attendance Record</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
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
            <Button type="submit" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit Issue"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
