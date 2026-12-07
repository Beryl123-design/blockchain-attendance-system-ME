"use client"

import { Bell, Info, AlertTriangle, Check } from "lucide-react"
import { useState, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { getBulletins, type BulletinRecord } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

export function NotificationsPanel() {
  const { authReady, profile } = useAuth()
  const [bulletins, setBulletins] = useState<BulletinRecord[]>([])
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState(false)

  const loadBulletins = useCallback(async () => {
    if (!authReady || !profile) return
    try {
      const res = await getBulletins()
      setBulletins(res.bulletins)
    } catch {
      // Fail gracefully if bulletins cannot be loaded
    }
  }, [authReady, profile])

  useEffect(() => {
    loadBulletins()
  }, [loadBulletins])

  useEffect(() => {
    if (open) {
      loadBulletins()
    }
  }, [open, loadBulletins])

  const unreadCount = bulletins.filter((b) => !readIds.has(b.id)).length

  const markAsRead = (id: string) => {
    setReadIds((prev) => new Set(prev).add(id))
  }

  const markAllAsRead = () => {
    setReadIds(new Set(bulletins.map((b) => b.id)))
  }

  const getIcon = (priority: BulletinRecord["priority"]) => {
    if (priority === "high") return <AlertTriangle className="h-4 w-4 text-red-600" />
    if (priority === "medium") return <Info className="h-4 w-4 text-steel-blue" />
    return <Bell className="h-4 w-4 text-muted-foreground" />
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="icon" className="relative">
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <Badge variant="destructive" className="absolute -right-2 -top-2 h-5 w-5 rounded-full p-0 text-xs flex items-center justify-center">
              {unreadCount}
            </Badge>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader className="flex flex-row items-center justify-between">
          <SheetTitle>Bulletins &amp; Notices</SheetTitle>
          {unreadCount > 0 && (
            <Button variant="ghost" size="sm" onClick={markAllAsRead}>
              Mark all read
            </Button>
          )}
        </SheetHeader>
        <ScrollArea className="h-[calc(100vh-8rem)] pr-4">
          <div className="mt-4 space-y-4">
            {bulletins.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">No bulletins published yet.</p>
            ) : (
              bulletins.map((item) => {
                const isRead = readIds.has(item.id)
                return (
                  <div
                    key={item.id}
                    className={`relative rounded-lg border p-4 ${isRead ? "bg-background" : "bg-muted/60"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3">
                        <div className="rounded-full bg-primary/10 p-2 mt-0.5">{getIcon(item.priority)}</div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-semibold">{item.title}</h4>
                            <Badge variant="outline" className="text-[10px] capitalize">
                              {item.priority}
                            </Badge>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">{item.content}</p>
                          <p className="mt-2 text-xs text-muted-foreground">
                            By {item.authorName} · {item.createdAt ? new Date(item.createdAt).toLocaleString() : ""}
                          </p>
                        </div>
                      </div>
                      {!isRead && (
                        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={() => markAsRead(item.id)}>
                          <Check className="h-4 w-4" />
                          <span className="sr-only">Mark as read</span>
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  )
}
