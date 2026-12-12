"use client"

import type React from "react"
import { useState, useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { toast } from "@/components/ui/use-toast"
import { Toaster } from "@/components/ui/toaster"
import { login, registerUser, isExpressMode } from "@/lib/api-client"
import { ECG_DEPARTMENTS, getJobTitlePlaceholder } from "@/lib/departments"
import { useAuth } from "@/components/auth-provider"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { PWAInstallButton } from "@/components/pwa-install-button"
import { AlertCircle, CheckCircle2, Eye, EyeOff, LogIn, Mail, KeyRound } from "lucide-react"

function formatAuthError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : fallback
  const host = typeof window !== "undefined" ? window.location.hostname : "this domain"

  if (raw.includes("auth/unauthorized-domain")) {
    return `Google Sign-In is not yet authorized on "${host}". You can sign in right now with Email & Password above, or add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`
  }
  if (raw.includes("auth/operation-not-allowed")) {
    return "Email/Password sign-in is not enabled yet in Firebase Console. Enable it under Authentication → Sign-in method → Email/Password."
  }
  if (
    raw.includes("auth/invalid-credential") ||
    raw.includes("auth/wrong-password") ||
    raw.includes("auth/user-not-found")
  ) {
    return "Invalid email or password. Please check your credentials and try again."
  }
  if (raw.includes("auth/email-already-in-use")) {
    return "An account with this email already exists. Sign in with your password or use Google Sign-In."
  }
  if (raw.includes("auth/weak-password")) {
    return "Password is too weak. Please choose a password with at least 8 characters."
  }
  if (raw.includes("auth/invalid-email")) {
    return "Please enter a valid email address."
  }
  if (raw.includes("auth/too-many-requests")) {
    return "Too many attempts. Please wait a moment or reset your password."
  }
  if (raw.includes("auth/popup-closed-by-user")) {
    return "Google Sign-In popup was closed before completing sign-in."
  }
  return raw || fallback
}

export default function SignInForm() {
  const {
    authReady,
    loading,
    profile,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resetPassword,
    setExpressSession,
  } = useAuth()
  const expressMode = isExpressMode()

  const [activeTab, setActiveTab] = useState("login")
  const [isLoading, setIsLoading] = useState(false)
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)
  const [resetMessage, setResetMessage] = useState<string | null>(null)
  const [isResetting, setIsResetting] = useState(false)

  // Email & Password fields
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [regEmail, setRegEmail] = useState("")
  const [regPassword, setRegPassword] = useState("")
  const [showRegPassword, setShowRegPassword] = useState(false)
  const [regConfirmPassword, setRegConfirmPassword] = useState("")
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false)
  const [regName, setRegName] = useState("")
  const [regDepartment, setRegDepartment] = useState<string>("Engineering")
  const [regJobTitle, setRegJobTitle] = useState("")
  const [isRegistering, setIsRegistering] = useState(false)
  const [registerError, setRegisterError] = useState<string | null>(null)

  const hasRedirectedRef = useRef(false)

  useEffect(() => {
    if (authReady && !loading && profile && !hasRedirectedRef.current) {
      hasRedirectedRef.current = true
      if (typeof window !== "undefined") {
        window.location.replace("/dashboard")
      }
    }
  }, [authReady, loading, profile])

  useEffect(() => {
    setLoginError(null)
    setRegisterError(null)
    setResetMessage(null)
  }, [activeTab])

  const handleGoogleSignIn = async () => {
    setIsGoogleLoading(true)
    setLoginError(null)
    setResetMessage(null)
    try {
      const syncedUser = await signInWithGoogle()
      toast({
        title: "Signed in",
        description: `Welcome back, ${syncedUser.name}!`,
      })
    } catch (error) {
      const message = formatAuthError(error, "Failed to sign in with Google.")
      setLoginError(message)
      toast({
        title: "Sign-in failed",
        description: message,
        variant: "destructive",
      })
    } finally {
      setIsGoogleLoading(false)
    }
  }

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError(null)
    setResetMessage(null)
    if (!email.includes("@") || !password) {
      setLoginError("Please enter a valid email and password.")
      return
    }
    setIsLoading(true)
    try {
      if (expressMode) {
        const response = await login(email, password)
        setExpressSession(response.user)
        toast({
          title: "Login Successful",
          description: `Welcome back, ${response.user.name}!`,
        })
      } else {
        const syncedUser = await signInWithEmail(email, password)
        toast({
          title: "Login Successful",
          description: `Welcome back, ${syncedUser.name}!`,
        })
      }
    } catch (error) {
      const message = formatAuthError(error, "Authentication failed.")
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

  const handleForgotPassword = async () => {
    setLoginError(null)
    setResetMessage(null)
    if (!email.trim() || !email.includes("@")) {
      setLoginError("Enter your email address above first, then click Forgot password.")
      return
    }
    setIsResetting(true)
    try {
      await resetPassword(email)
      const msg = `Password reset link sent to ${email.trim()}. Check your inbox and spam folder.`
      setResetMessage(msg)
      toast({
        title: "Reset Email Sent",
        description: msg,
      })
    } catch (error) {
      const message = formatAuthError(error, "Could not send password reset email.")
      setLoginError(message)
    } finally {
      setIsResetting(false)
    }
  }

  const handleRegister = async (e: React.FormEvent) => {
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
      if (expressMode) {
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
      } else {
        const syncedUser = await signUpWithEmail({
          email: regEmail,
          password: regPassword,
          name: regName,
          department: regDepartment || "General",
          jobTitle: regJobTitle || "Staff",
        })
        toast({
          title: "Account Created",
          description: `Welcome, ${syncedUser.name}!`,
        })
      }
    } catch (error) {
      const message = formatAuthError(error, "Registration failed.")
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
      <CardContent className="space-y-4">
        <Tabs defaultValue="login" value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-2 mb-4">
            <TabsTrigger value="login" className="data-[state=active]:bg-steel-blue data-[state=active]:text-white">
              Sign In
            </TabsTrigger>
            <TabsTrigger value="register" className="data-[state=active]:bg-steel-blue data-[state=active]:text-white">
              Create Account
            </TabsTrigger>
          </TabsList>

          <TabsContent value="login" className="space-y-4">
            <form id="login-form" onSubmit={handleEmailSignIn} className="grid gap-4">
              {loginError && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{loginError}</AlertDescription>
                </Alert>
              )}
              {resetMessage && (
                <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <AlertDescription>{resetMessage}</AlertDescription>
                </Alert>
              )}
              <div className="grid gap-2">
                <Label htmlFor="email" className="text-navy">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="border-steel-blue/50 focus-visible:ring-steel-blue"
                />
              </div>
              <div className="grid gap-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="text-navy">Password</Label>
                  {!expressMode && (
                    <button
                      type="button"
                      data-inline-button="true"
                      onClick={handleForgotPassword}
                      disabled={isResetting}
                      className="text-xs font-medium text-steel-blue hover:underline disabled:opacity-50"
                    >
                      {isResetting ? "Sending..." : "Forgot password?"}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="pr-11 border-steel-blue/50 focus-visible:ring-steel-blue"
                  />
                  <button
                    type="button"
                    data-inline-button="true"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 z-10 flex w-10 items-center justify-center rounded-r-md text-navy/80 hover:text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-steel-blue"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
                  </button>
                </div>
              </div>
              <Button
                type="submit"
                className="w-full h-10 bg-steel-blue hover:bg-steel-blue/90 text-white font-medium"
                disabled={isLoading || isGoogleLoading}
              >
                <Mail className="mr-2 h-4 w-4" />
                {isLoading ? "Signing In..." : "Sign In with Email"}
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="register" className="space-y-4">
            <form onSubmit={handleRegister} className="grid gap-3.5">
              {registerError && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{registerError}</AlertDescription>
                </Alert>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="reg-name" className="text-navy">Full Name</Label>
                <Input
                  id="reg-name"
                  placeholder="Kwame Mensah"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="reg-email" className="text-navy">Email</Label>
                <Input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@company.com"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="reg-department" className="text-navy">Department</Label>
                  <Select value={regDepartment} onValueChange={setRegDepartment}>
                    <SelectTrigger id="reg-department">
                      <SelectValue placeholder="Select department" />
                    </SelectTrigger>
                    <SelectContent>
                      {ECG_DEPARTMENTS.map((dept) => (
                        <SelectItem key={dept} value={dept}>
                          {dept}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="reg-job-title" className="text-navy">Job Title</Label>
                  <Input
                    id="reg-job-title"
                    value={regJobTitle}
                    onChange={(e) => setRegJobTitle(e.target.value)}
                    placeholder={getJobTitlePlaceholder(regDepartment)}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="reg-password" className="text-navy">Password (min 8 characters)</Label>
                <div className="relative">
                  <Input
                    id="reg-password"
                    type={showRegPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    required
                    className="pr-11 border-steel-blue/50 focus-visible:ring-steel-blue"
                  />
                  <button
                    type="button"
                    data-inline-button="true"
                    onClick={() => setShowRegPassword((prev) => !prev)}
                    aria-label={showRegPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 z-10 flex w-10 items-center justify-center rounded-r-md text-navy/80 hover:text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-steel-blue"
                  >
                    {showRegPassword ? <EyeOff className="h-4 w-4 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
                  </button>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="reg-confirm-password" className="text-navy">Confirm Password</Label>
                <div className="relative">
                  <Input
                    id="reg-confirm-password"
                    type={showRegConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    required
                    className="pr-11 border-steel-blue/50 focus-visible:ring-steel-blue"
                  />
                  <button
                    type="button"
                    data-inline-button="true"
                    onClick={() => setShowRegConfirmPassword((prev) => !prev)}
                    aria-label={showRegConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                    className="absolute inset-y-0 right-0 z-10 flex w-10 items-center justify-center rounded-r-md text-navy/80 hover:text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-steel-blue"
                  >
                    {showRegConfirmPassword ? <EyeOff className="h-4 w-4 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
                  </button>
                </div>
              </div>
              <Button
                type="submit"
                className="w-full h-10 bg-steel-blue hover:bg-steel-blue/90 text-white font-medium"
                disabled={isRegistering || isGoogleLoading}
              >
                <KeyRound className="mr-2 h-4 w-4" />
                {isRegistering ? "Creating Account..." : "Create Account"}
              </Button>
            </form>
          </TabsContent>
        </Tabs>

        {!expressMode && (
          <>
            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-card px-2 text-muted-foreground">Or continue with</span>
              </div>
            </div>

            <Button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isGoogleLoading || isLoading || isRegistering || loading}
              className="w-full h-10 bg-steel-blue hover:bg-steel-blue/90 text-white font-medium"
            >
              <LogIn className="mr-2 h-4 w-4" />
              {isGoogleLoading ? "Signing in with Google..." : "Sign in with Google"}
            </Button>
          </>
        )}
      </CardContent>
      <CardFooter className="flex flex-col gap-3">
        <PWAInstallButton variant="card" />
        <div className="text-sm text-muted-foreground text-center">
          Blockchain-enabled attendance monitoring system
        </div>
      </CardFooter>
      <Toaster />
    </Card>
  )
}
