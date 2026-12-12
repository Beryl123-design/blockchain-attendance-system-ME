"use client"

import { useState } from "react"
import { Download, MonitorSmartphone, Share, PlusSquare, CheckCircle2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { usePWAInstall } from "@/hooks/use-pwa-install"
import { cn } from "@/lib/utils"

interface PWAInstallButtonProps {
  variant?: "header" | "card"
  className?: string
}

export function PWAInstallButton({ variant = "header", className }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall()
  const [guideOpen, setGuideOpen] = useState(false)
  const [isPrompting, setIsPrompting] = useState(false)

  // Automatically hide once running as an installed standalone app
  if (isInstalled) {
    return null
  }

  const handleClick = async () => {
    if (isInstallable) {
      setIsPrompting(true)
      try {
        await install()
      } finally {
        setIsPrompting(false)
      }
      return
    }
    setGuideOpen(true)
  }

  return (
    <>
      {variant === "card" ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => void handleClick()}
          disabled={isPrompting}
          className={cn(
            "w-full h-10 border-steel-blue/50 bg-white text-navy hover:bg-blue-50 font-medium",
            className,
          )}
        >
          <Download className="mr-2 h-4 w-4 text-steel-blue" />
          {isPrompting
            ? "Opening Install Prompt..."
            : isIOS
              ? "Install App on iPhone / iPad"
              : "Install App on This Device"}
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleClick()}
          disabled={isPrompting}
          title="Install ECG Blockchain Attendance as an app on this device"
          className={cn("border-steel-blue/40 text-navy hover:bg-blue-50", className)}
        >
          <Download className="h-4 w-4 sm:mr-1.5 text-steel-blue" />
          <span className="hidden sm:inline">Install App</span>
        </Button>
      )}

      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-navy">
              <MonitorSmartphone className="h-5 w-5 text-steel-blue" />
              Install ECG Blockchain Attendance
            </DialogTitle>
            <DialogDescription>
              Install this app on your desktop, Android phone, or iPhone/iPad for one-tap access in its own dedicated
              window.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-sm text-slate-700">
            {isInIframe && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <strong>Preview Mode Note:</strong> Browsers only show the native one-click <strong>Install</strong>{" "}
                dialog when the app is opened directly in its own browser tab (outside an embedded preview frame). Open
                the app&apos;s direct URL in a new tab to install it onto your device.
              </div>
            )}

            {isIOS ? (
              <div className="rounded-md border bg-slate-50 p-3.5 space-y-2">
                <p className="font-semibold text-navy">On iPhone &amp; iPad (Safari)</p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs">
                  <li className="flex items-start gap-1.5">
                    <span>1.</span>
                    <span>
                      Tap the <Share className="inline h-3.5 w-3.5 text-steel-blue mx-0.5" /> <strong>Share</strong>{" "}
                      button in the Safari toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-1.5">
                    <span>2.</span>
                    <span>
                      Scroll down and tap <PlusSquare className="inline h-3.5 w-3.5 text-steel-blue mx-0.5" />{" "}
                      <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-1.5">
                    <span>3.</span>
                    <span>
                      Tap <strong>Add</strong> — the ECG Attend icon will appear on your home screen.
                    </span>
                  </li>
                </ol>
              </div>
            ) : (
              <>
                <div className="rounded-md border bg-slate-50 p-3.5 space-y-1.5">
                  <p className="font-semibold text-navy text-xs uppercase tracking-wide">
                    Desktop (Chrome / Microsoft Edge)
                  </p>
                  <p className="text-xs leading-relaxed">
                    Click the <strong>Install icon</strong> on the right side of your browser&apos;s address bar (or
                    open browser menu <strong>⋮ → Cast, save, and share → Install page as app</strong>) to pin ECG
                    Attend to your taskbar or desktop.
                  </p>
                </div>

                <div className="rounded-md border bg-slate-50 p-3.5 space-y-1.5">
                  <p className="font-semibold text-navy text-xs uppercase tracking-wide">Android (Chrome / Edge)</p>
                  <p className="text-xs leading-relaxed">
                    Tap the browser menu <strong>⋮</strong> in the top-right corner and select{" "}
                    <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </p>
                </div>

                <div className="rounded-md border bg-slate-50 p-3.5 space-y-1.5">
                  <p className="font-semibold text-navy text-xs uppercase tracking-wide">iPhone / iPad (Safari)</p>
                  <p className="text-xs leading-relaxed">
                    Tap <strong>Share</strong> at the bottom of Safari, then select <strong>Add to Home Screen</strong>.
                  </p>
                </div>
              </>
            )}

            <div className="flex items-center gap-2 text-xs text-emerald-700 pt-1">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Opens in a focused standalone window with your live Firebase &amp; blockchain session.</span>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="bg-steel-blue hover:bg-steel-blue/90 text-white"
            >
              Got it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
