"use client"

import type React from "react"
import { useState, useEffect, useCallback, useRef } from "react"
import { Plus, RefreshCw, Download, Pencil, Trash2 } from "lucide-react"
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
  updateBulletin,
  deleteBulletin as apiDeleteBulletin,
  createAuditLog,
  type BulletinRecord,
} from "@/lib/api-client"
import { DEFAULT_SECURITY_TIPS } from "@/lib/default-security-tips"
import { useAuth } from "@/components/auth-provider"

export function ManageBulletins() {
  const { profile } = useAuth()
  const [bulletins, setBulletins] = useState<BulletinRecord[]>([])
  const [newBulletin, setNewBulletin] = useState({ title: "", content: "" })
  const [editingTip, setEditingTip] = useState<BulletinRecord | null>(null)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [importing, setImporting] = useState(false)
  const autoSeededRef = useRef(false)

  const importMissingDefaultTips = useCallback(
    async (existing: BulletinRecord[], silent = false) => {
      const existingTitles = new Set(existing.map((b) => b.title.trim().toLowerCase()))
      const toImport = DEFAULT_SECURITY_TIPS.filter((tip) => !existingTitles.has(tip.title.trim().toLowerCase()))
      if (toImport.length === 0) {
        if (!silent) {
          toast({
            title: "Already Imported",
            description: "All default cybersecurity tips are already published on the live page.",
          })
        }
        return existing
      }

      setImporting(true)
      try {
        const created: BulletinRecord[] = []
        for (const tip of toImport) {
          const res = await createBulletin({
            title: tip.title,
            content: tip.content,
            priority: tip.priority,
            authorName: profile?.name || "System Admin",
          })
          created.push(res.bulletin)
        }

        const merged = [...created, ...existing]
        setBulletins(merged)

        await createAuditLog({
          eventType: "Security Tips Imported",
          description: `Imported ${created.length} default cybersecurity tip(s) to the live security tips list`,
          userRole: profile?.role,
          userName: profile?.name,
          userEmail: profile?.email,
        }).catch(() => {})

        if (!silent) {
          toast({
            title: "Default Tips Imported",
            description: `Added ${created.length} cybersecurity tip(s) to the live page.`,
          })
        }
        return merged
      } catch (error) {
        if (!silent) {
          toast({
            title: "Import Failed",
            description: error instanceof Error ? error.message : "Could not import default security tips.",
            variant: "destructive",
          })
        }
        return existing
      } finally {
        setImporting(false)
      }
    },
    [profile],
  )

  const loadBulletins = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getBulletins()
      if (res.bulletins.length === 0 && !autoSeededRef.current && profile) {
        autoSeededRef.current = true
        await importMissingDefaultTips([], true)
      } else {
        setBulletins(res.bulletins)
      }
    } catch (error) {
      console.error("Failed to fetch security tips:", error)
    } finally {
      setLoading(false)
    }
  }, [profile, importMissingDefaultTips])

  useEffect(() => {
    void loadBulletins()
  }, [loadBulletins])

  const openCreateDialog = () => {
    setEditingTip(null)
    setNewBulletin({ title: "", content: "" })
    setOpen(true)
  }

  const openEditDialog = (tip: BulletinRecord) => {
    setEditingTip(tip)
    setNewBulletin({ title: tip.title, content: tip.content })
    setOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newBulletin.title.trim() || !newBulletin.content.trim()) return

    setSaving(true)
    try {
      if (editingTip) {
        await updateBulletin(editingTip.id, {
          title: newBulletin.title,
          content: newBulletin.content,
          priority: editingTip.priority || "medium",
        })
        setBulletins((prev) =>
          prev.map((b) =>
            b.id === editingTip.id
              ? { ...b, title: newBulletin.title.trim(), content: newBulletin.content.trim() }
              : b,
          ),
        )
        await createAuditLog({
          eventType: "Security Tip Updated",
          description: `Updated security tip "${newBulletin.title.trim()}"`,
          userRole: profile?.role,
          userName: profile?.name,
          userEmail: profile?.email,
        }).catch(() => {})

        toast({
          title: "Security Tip Updated",
          description: "Your updated tip is now live for staff members.",
        })
      } else {
        const res = await createBulletin({
          title: newBulletin.title,
          content: newBulletin.content,
          priority: "medium",
          authorName: profile?.name,
        })
        setBulletins((prev) => [res.bulletin, ...prev])
        await createAuditLog({
          eventType: "Security Tip Published",
          description: `Published security tip "${res.bulletin.title}"`,
          userRole: profile?.role,
          userName: profile?.name,
          userEmail: profile?.email,
        }).catch(() => {})

        toast({
          title: "Security Tip Published",
          description: "The tip is now live in the staff Security Tip pop-up card.",
        })
      }

      setNewBulletin({ title: "", content: "" })
      setEditingTip(null)
      setOpen(false)
    } catch (error) {
      toast({
        title: editingTip ? "Update Failed" : "Publish Failed",
        description: error instanceof Error ? error.message : "Could not save security tip.",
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
      toast({ title: "Security Tip Deleted" })
    } catch (error) {
      toast({
        title: "Delete Failed",
        description: error instanceof Error ? error.message : "Could not delete security tip.",
        variant: "destructive",
      })
    }
  }

  const missingDefaultsCount = DEFAULT_SECURITY_TIPS.filter(
    (tip) => !bulletins.some((b) => b.title.trim().toLowerCase() === tip.title.trim().toLowerCase()),
  ).length

  return (
    <Card className="border-slate-200 shadow-none">
      <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-4">
        <div>
          <CardTitle className="text-navy">Security Tips &amp; Bulletins</CardTitle>
          <CardDescription>
            Manage live cybersecurity tips shown in the floating Security Tip pop-up card on Employee, Supervisor, and
            HR dashboards.
          </CardDescription>
        </div>
        <Button variant="outline" size="icon" onClick={() => void loadBulletins()} disabled={loading || importing}>
          <RefreshCw className={`h-4 w-4 ${loading || importing ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent className="pt-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
              setOpen(nextOpen)
              if (!nextOpen) {
                setEditingTip(null)
                setNewBulletin({ title: "", content: "" })
              }
            }}
          >
            <DialogTrigger asChild>
              <Button onClick={openCreateDialog} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                <Plus className="mr-2 h-4 w-4" />
                Add Security Tip
              </Button>
            </DialogTrigger>
            <DialogContent>
              <form onSubmit={handleSubmit}>
                <DialogHeader>
                  <DialogTitle>{editingTip ? "Edit Security Tip" : "Publish Security Tip"}</DialogTitle>
                  <DialogDescription>
                    Active tips automatically rotate inside the floating Security Tip pop-up card for staff members.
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
                    {saving ? "Saving..." : editingTip ? "Save Changes" : "Publish Tip"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          {missingDefaultsCount > 0 && (
            <Button
              variant="outline"
              disabled={importing || loading}
              onClick={() => void importMissingDefaultTips(bulletins, false)}
            >
              <Download className="mr-2 h-4 w-4" />
              {importing ? "Importing..." : `Import Default Tips (${missingDefaultsCount})`}
            </Button>
          )}
        </div>

        <ScrollArea className="h-[500px] pr-4">
          <div className="space-y-3">
            {loading || importing ? (
              <div className="text-center py-8 text-muted-foreground text-sm">
                {importing ? "Importing starter security tips to live database..." : "Loading security tips..."}
              </div>
            ) : bulletins.length > 0 ? (
              bulletins.map((bulletin) => (
                <Card key={bulletin.id} className="border-slate-200 shadow-none">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-3">
                      <CardTitle className="text-base text-navy">{bulletin.title}</CardTitle>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button variant="outline" size="sm" onClick={() => openEditDialog(bulletin)}>
                          <Pencil className="mr-1.5 h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-red-600 border-red-200 hover:bg-red-50"
                          onClick={() => void handleDelete(bulletin.id)}
                        >
                          <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                          Delete
                        </Button>
                      </div>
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
              <div className="text-center py-10 text-muted-foreground text-sm border border-dashed border-slate-200 rounded-lg space-y-3">
                <p>No live security tips published yet.</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void importMissingDefaultTips(bulletins, false)}
                >
                  <Download className="mr-2 h-4 w-4" />
                  Import Default Security Tips
                </Button>
              </div>
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
