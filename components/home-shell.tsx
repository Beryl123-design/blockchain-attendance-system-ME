"use client"

import dynamic from "next/dynamic"

const SignInForm = dynamic(() => import("@/components/sign-in-form"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-[280px] items-center justify-center">
      <div className="text-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-steel-blue border-t-transparent mx-auto mb-3" />
        <p className="text-sm text-navy font-medium">Loading sign-in...</p>
      </div>
    </div>
  ),
})

export function HomeShell() {
  return <SignInForm />
}
