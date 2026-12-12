import type React from "react"
import type { Metadata, Viewport } from "next"
import "./globals.css"
import { AuthProvider } from "@/components/auth-provider"
import { ErrorBoundary } from "@/components/error-boundary"
import { PwaProvider } from "@/components/pwa-provider"

export const viewport: Viewport = {
  themeColor: "#4682b4",
  width: "device-width",
  initialScale: 1,
}

export const metadata: Metadata = {
  title: "ECG Blockchain Attendance",
  description:
    "Blockchain-verified workforce attendance, field GPS dispatch, and compliance monitoring for ECG Accra West.",
  applicationName: "ECG Blockchain Attendance",
  openGraph: {
    title: "ECG Blockchain Attendance",
    description:
      "Blockchain-verified workforce attendance, field GPS dispatch, and compliance monitoring for ECG Accra West.",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "ECG Attend",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased" suppressHydrationWarning>
        <ErrorBoundary>
          <AuthProvider>
            {children}
            <PwaProvider />
          </AuthProvider>
        </ErrorBoundary>
      </body>
    </html>
  )
}
