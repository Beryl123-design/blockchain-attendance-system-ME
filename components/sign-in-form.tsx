"use client"

import type React from "react"
import { useState, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { toast } from "@/components/ui/use-toast"
import { Toaster } from "@/components/ui/toaster"
import { login, registerUser, isExpressMode } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { AlertCircle, ShieldCheck, LogIn } from "lucide-react"

export default function SignInForm() {
  const router = useRouter()
  const { authReady, loading, profile, signInWithGoogle, setExpressSession } = useAuth()
  const expressMode = isExpressMode()

  const [activeTab, setActiveTab] = useState("login")
  const [isLoading, setIsLoading] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)

  // Express mode credential fields
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [regEmail, setRegEmail] = useState("")
  const [regPassword, setRegPassword] = useState("")
  const [regConfirmPassword, setRegConfirmPassword] = useState("")
  const [regName, setRegName] = useState("")
  const [regDepartment, setRegDepartment] = useState("")
  const [regJobTitle, setRegJobTitle] = useState("")
  const [isRegistering, setIsRegistering] = useState(false)
  const [registerError, setRegisterError] = useState<string | null>(null)

  const hasRedirectedRef = useRef(false)

  useEffect(() => {
    if (authReady && !loading && profile && !hasRedirectedRef.current) {
      hasRedirectedRef.current = true
      router.replace("/dashboard")
    }
  }, [authReady, loading, profile, router])

  useEffect(() => {
    setLoginError(null)
    setRegisterError(null)
  }, [activeTab])

  const handleGoogleSignIn = async () => {
    setIsLoading(true)
    setLoginError(null)
    try {
      const syncedUser = await signInWithGoogle()
      toast({
        title: "Signed in",
        description: `Welcome back, ${syncedUser.name}!`,
      })
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : "Failed to sign in with Google."
      const isUnauthorizedDomain = rawMessage.includes("auth/unauthorized-domain")
      const host = typeof window !== "undefined" ? window.location.hostname : "this domain"
      const message = isUnauthorizedDomain
        ? `This domain (${host}) is not yet authorized in Firebase Authentication. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains, then try again.`
        : rawMessage
      setLoginError(message)
      toast({
        title: isUnauthorizedDomain ? "Domain Not Authorized" : "Sign-in failed",
        description: message,
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }

  const handleExpressSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError(null)
    if (!email.includes("@") || !password) {
      setLoginError("Please enter a valid email and password.")
      return
    }
    setIsLoading(true)
    try {
      const response = await login(email, password)
      setExpressSession(response.user)
      toast({
        title: "Login Successful",
        description: `Welcome back, ${response.user.name}!`,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : "Authentication failed."
      setLoginError(message)
      toast({
        title: "Login Failed",
        description: message,
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }

  const handleExpressRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setRegisterError(null)
    if (!regName.trim() || !regEmail.includes("@") || regPassword.length < 8) {
      setRegisterError("Name, valid email, and an 8+ character password are required.")
      return
    }
    if (regPassword !== regConfirmPassword) {
      setRegisterError("Passwords do not match.")
      return
    }
    setIsRegistering(true)
    try {
      const response = await registerUser({
        email: regEmail,
        password: regPassword,
        name: regName,
        department: regDepartment || "General",
        jobTitle: regJobTitle || "Staff",
      })
      setExpressSession(response.user)
      toast({
        title: "Account Created",
        description: `Welcome, ${response.user.name}!`,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : "Registration failed."
      setRegisterError(message)
      toast({
        title: "Registration Failed",
        description: message,
        variant: "destructive",
      })
    } finally {
      setIsRegistering(false)
    }
  }

  if (!authReady || loading || profile) {
    return (
      <Card className="w-full max-w-md shadow-lg border-steel-blue">
        <CardContent className="py-12 flex flex-col items-center justify-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-steel-blue border-t-transparent" />
          <p className="text-sm font-medium text-navy">
            {profile ? "Opening your dashboard..." : "Restoring your session..."}
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="w-full max-w-md shadow-lg border-steel-blue">
      <CardHeader className="space-y-1 text-center">
        <CardTitle className="text-3xl font-bold tracking-tight text-navy">Welcome</CardTitle>
        <CardDescription>Access your blockchain attendance dashboard</CardDescription>
      </CardHeader>
      <CardContent>
        {!expressMode ? (
          <div className="grid gap-4">
            {loginError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{loginError}</AlertDescription>
              </Alert>
            )}

            <div className="rounded-md bg-light-gray/70 p-4 text-sm text-navy flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-steel-blue shrink-0 mt-0.5" />
              <p>
                Sign in with your verified Google account. Your profile, attendance records, leave requests, and audit
                history sync directly with the database.
              </p>
            </div>

            <Button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isLoading || loading}
              className="w-full h-11 bg-steel-blue hover:bg-steel-blue/90 text-white font-medium"
            >
              <LogIn className="mr-2 h-4 w-4" />
              {isLoading ? "Signing in..." : "Sign in with Google"}
            </Button>
          </div>
        ) : (
          <Tabs defaultValue="login" value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid w-full grid-cols-2 mb-4">
              <TabsTrigger value="login" className="data-[state=active]:bg-steel-blue data-[state=active]:text-white">
                Login
              </TabsTrigger>
              <TabsTrigger value="register" className="data-[state=active]:bg-steel-blue data-[state=active]:text-white">
                Register
              </TabsTrigger>
            </TabsList>

            <TabsContent value="login">
              <form id="login-form" onSubmit={handleExpressSignIn} className="grid gap-4">
                {loginError && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{loginError}</AlertDescription>
                  </Alert>
                )}
                <div className="grid gap-2">
                  <Label htmlFor="email" className="text-navy">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="name@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="border-steel-blue/50 focus-visible:ring-steel-blue"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="password" className="text-navy">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="border-steel-blue/50 focus-visible:ring-steel-blue"
                  />
                </div>
                <Button type="submit" className="w-full bg-steel-blue hover:bg-steel-blue/90" disabled={isLoading}>
                  {isLoading ? "Signing In..." : "Sign In"}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="register">
              <form onSubmit={handleExpressRegister} className="grid gap-4">
                {registerError && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{registerError}</AlertDescription>
                  </Alert>
                )}
                <div className="grid gap-2">
                  <Label htmlFor="reg-name" className="text-navy">Full Name</Label>
                  <Input id="reg-name" value={regName} onChange={(e) => setRegName(e.target.value)} required />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="reg-email" className="text-navy">Email</Label>
                  <Input id="reg-email" type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="reg-password" className="text-navy">Password (min 8 chars)</Label>
                  <Input id="reg-password" type="password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} required />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="reg-confirm-password" className="text-navy">Confirm Password</Label>
                  <Input id="reg-confirm-password" type="password" value={regConfirmPassword} onChange={(e) => setRegConfirmPassword(e.target.value)} required />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="reg-department" className="text-navy">Department</Label>
                  <Input id="reg-department" value={regDepartment} onChange={(e) => setRegDepartment(e.target.value)} placeholder="Engineering" />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="reg-job-title" className="text-navy">Job Title</Label>
                  <Input id="reg-job-title" value={regJobTitle} onChange={(e) => setRegJobTitle(e.target.value)} placeholder="Software Engineer" />
                </div>
                <Button type="submit" className="w-full bg-steel-blue hover:bg-steel-blue/90" disabled={isRegistering}>
                  {isRegistering ? "Registering..." : "Create Account"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
      <CardFooter className="flex flex-col">
        <div className="text-sm text-muted-foreground text-center mt-2">
          Blockchain-enabled attendance monitoring system
        </div>
      </CardFooter>
      <Toaster />
    </Card>
  )
}
