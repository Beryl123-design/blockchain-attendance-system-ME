"use client"

import { useState, useEffect, useCallback } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Clock, Search, Shield, User, RefreshCw } from "lucide-react"
import { getAuditLogs, type AuditLogRecord } from "@/lib/api-client"

export function OTPAccessHistory() {
  const [searchTerm, setSearchTerm] = useState("")
  const [logs, setLogs] = useState<AuditLogRecord[]>([])
  const [loading, setLoading] = useState(true)

  const loadHistory = useCallback(async () => {
    setLoading(true)
    try {
      const allLogs = await getAuditLogs({ allUsers: true, max: 100 })
      setLogs(
        allLogs.filter((l) => {
          const ev = l.eventType.toLowerCase()
          const desc = l.description.toLowerCase()
          return (
            ev.includes("2fa") ||
            ev.includes("totp") ||
            ev.includes("otp") ||
            ev.includes("payroll") ||
            desc.includes("2fa") ||
            desc.includes("authenticator") ||
            desc.includes("otp")
          )
        }),
      )
    } catch (error) {
      console.error("Failed to fetch 2FA & payroll audit history:", error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadHistory()
  }, [loadHistory])

  const filteredHistory = logs.filter((item) => {
    const q = searchTerm.toLowerCase()
    return (
      item.userName.toLowerCase().includes(q) ||
      item.userEmail.toLowerCase().includes(q) ||
      item.eventType.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q)
    )
  })

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center">
            <Shield className="mr-2 h-5 w-5" />
            2FA &amp; Payroll Security Audit History
          </CardTitle>
          <CardDescription>
            Persisted audit trail for Authenticator App 2FA enrollments, verifications, lockouts, and payroll actions
          </CardDescription>
        </div>
        <Button variant="outline" size="icon" onClick={() => void loadHistory()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search by actor, event type, or details..."
              className="pl-8"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Initiated By</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead>Timestamp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                      Loading audit logs...
                    </TableCell>
                  </TableRow>
                ) : filteredHistory.length > 0 ? (
                  filteredHistory.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="flex items-center">
                          <User className="mr-2 h-4 w-4 text-muted-foreground" />
                          <div>
                            <div className="font-medium">{item.userName}</div>
                            <div className="text-xs text-muted-foreground">{item.userEmail}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="font-medium">{item.eventType}</TableCell>
                      <TableCell>{item.description}</TableCell>
                      <TableCell>
                        <div className="flex items-center text-sm">
                          <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
                          {new Date(item.createdAt).toLocaleString()}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                      {searchTerm ? `No results found for "${searchTerm}"` : "No 2FA or payroll security events recorded yet"}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
