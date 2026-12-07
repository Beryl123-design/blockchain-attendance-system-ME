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
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Manage Bulletins</CardTitle>
          <CardDescription>Create and manage cybersecurity awareness bulletins</CardDescription>
        </div>
        <Button variant="outline" size="icon" onClick={() => void loadBulletins()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent>
        <div className="mb-4">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Add New Bulletin
              </Button>
            </DialogTrigger>
            <DialogContent>
              <form onSubmit={handleSubmit}>
                <DialogHeader>
                  <DialogTitle>Create New Bulletin</DialogTitle>
                  <DialogDescription>Add a new cybersecurity awareness bulletin for employees</DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                  <div className="grid gap-2">
                    <Label htmlFor="title">Title</Label>
                    <Input
                      id="title"
                      value={newBulletin.title}
                      onChange={(e) => setNewBulletin((prev) => ({ ...prev, title: e.target.value }))}
                      placeholder="Enter bulletin title"
                      required
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="content">Content</Label>
                    <Textarea
                      id="content"
                      value={newBulletin.content}
                      onChange={(e) => setNewBulletin((prev) => ({ ...prev, content: e.target.value }))}
                      placeholder="Enter bulletin content"
                      className="min-h-[100px]"
                      required
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={saving}>
                    {saving ? "Publishing..." : "Create Bulletin"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <ScrollArea className="h-[500px] pr-4">
          <div className="space-y-4">
            {loading ? (
              <div className="text-center py-8 text-muted-foreground">Loading bulletins...</div>
            ) : bulletins.length > 0 ? (
              bulletins.map((bulletin) => (
                <Card key={bulletin.id}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-lg">{bulletin.title}</CardTitle>
                      <Button variant="destructive" size="sm" onClick={() => void handleDelete(bulletin.id)}>
                        Delete
                      </Button>
                    </div>
                    <CardDescription>
                      Posted on {bulletin.createdAt ? new Date(bulletin.createdAt).toLocaleDateString() : "-"} by{" "}
                      {bulletin.authorName}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">{bulletin.content}</p>
                  </CardContent>
                </Card>
              ))
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                No bulletins published yet. Click &quot;Add New Bulletin&quot; to publish one.
              </div>
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
