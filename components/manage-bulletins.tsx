"use client"

import type React from "react"
import { useState, useEffect, useCallback } from "react"
import { Plus, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ScrollArea } from "@/components/ui/scroll-area"
import { toast } from "@/components/ui/use-toast"
import {
  getBulletins,
  createBulletin,
  deleteBulletin as apiDeleteBulletin,
  createAuditLog,
  type BulletinRecord,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

export function ManageBulletins() {
  const { profile } = useAuth()
  const [bulletins, setBulletins] = useState<BulletinRecord[]>([])
  const [newBulletin, setNewBulletin] = useState({ title: "", content: "" })
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const loadBulletins = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getBulletins()
      setBulletins(res.bulletins)
    } catch (error) {
      console.error("Failed to fetch bulletins:", error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBulletins()
  }, [loadBulletins])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newBulletin.title.trim() || !newBulletin.content.trim()) return

    setSaving(true)
    try {
      const res = await createBulletin({
        title: newBulletin.title,
        content: newBulletin.content,
        priority: "medium",
        authorName: profile?.name,
      })
      setBulletins((prev) => [res.bulletin, ...prev])
      await createAuditLog({
        eventType: "Bulletin Created",
        description: `Published bulletin "${res.bulletin.title}"`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      toast({
        title: "Bulletin Published",
        description: "The bulletin has been saved to the database.",
      })
      setNewBulletin({ title: "", content: "" })
      setOpen(false)
    } catch (error) {
      toast({
        title: "Publish Failed",
        description: error instanceof Error ? error.message : "Could not create bulletin.",
        variant: "destructive",
      })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await apiDeleteBulletin(id)
      setBulletins((prev) => prev.filter((b) => b.id !== id))
      toast({ title: "Bulletin Deleted" })
    } catch (error) {
      toast({
        title: "Delete Failed",
        description: error instanceof Error ? error.message : "Could not delete bulletin.",
        variant: "destructive",
      })
    }
  }

  return (
    <Card className="border-slate-200 shadow-none">
      <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-4">
        <div>
          <CardTitle className="text-navy">Security Tips &amp; Bulletins</CardTitle>
          <CardDescription>
            Publish cybersecurity tips here — active tips automatically appear in the floating Security Tip card on
            Employee, Supervisor, and HR dashboards.
          </CardDescription>
        </div>
        <Button variant="outline" size="icon" onClick={() => void loadBulletins()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent className="pt-5">
        <div className="mb-4">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                <Plus className="mr-2 h-4 w-4" />
                Add Security Tip
              </Button>
            </DialogTrigger>
            <DialogContent>
              <form onSubmit={handleSubmit}>
                <DialogHeader>
                  <DialogTitle>Publish Security Tip</DialogTitle>
                  <DialogDescription>
                    This tip will rotate inside the floating Security Tip pop-up card for staff members.
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                  <div className="grid gap-2">
                    <Label htmlFor="title">Tip Title</Label>
                    <Input
                      id="title"
                      value={newBulletin.title}
                      onChange={(e) => setNewBulletin((prev) => ({ ...prev, title: e.target.value }))}
                      placeholder="e.g., Verify Field GPS Before Clock-Out"
                      required
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="content">Tip Message</Label>
                    <Textarea
                      id="content"
                      value={newBulletin.content}
                      onChange={(e) => setNewBulletin((prev) => ({ ...prev, content: e.target.value }))}
                      placeholder="Enter clear guidance to show in the staff Security Tip pop-up..."
                      className="min-h-[100px]"
                      required
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={saving} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                    {saving ? "Publishing..." : "Publish Tip"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <ScrollArea className="h-[500px] pr-4">
          <div className="space-y-3">
            {loading ? (
              <div className="text-center py-8 text-muted-foreground text-sm">Loading security tips...</div>
            ) : bulletins.length > 0 ? (
              bulletins.map((bulletin) => (
                <Card key={bulletin.id} className="border-slate-200 shadow-none">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-3">
                      <CardTitle className="text-base text-navy">{bulletin.title}</CardTitle>
                      <Button variant="outline" size="sm" className="text-red-600 border-red-200 hover:bg-red-50" onClick={() => void handleDelete(bulletin.id)}>
                        Delete
                      </Button>
                    </div>
                    <CardDescription className="text-xs">
                      Published {bulletin.createdAt ? new Date(bulletin.createdAt).toLocaleDateString() : "-"} by{" "}
                      {bulletin.authorName}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-slate-700 leading-relaxed">{bulletin.content}</p>
                  </CardContent>
                </Card>
              ))
            ) : (
              <div className="text-center py-10 text-muted-foreground text-sm border border-dashed border-slate-200 rounded-lg">
                No custom security tips published yet. Default cybersecurity tips are currently shown to staff until you
                add one above.
              </div>
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
