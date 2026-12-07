"use client"

import React from "react"
import { AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"

interface ErrorBoundaryState {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, message: "" }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = "An unexpected error occurred while loading your data."
    try {
      const parsed = JSON.parse(error.message)
      if (parsed?.error) {
        message = parsed.error
      }
    } catch {
      if (error?.message) message = error.message
    }
    return { hasError: true, message }
  }

  componentDidCatch(error: Error) {
    console.error("Application error boundary caught:", error)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-light-gray p-4">
          <Card className="w-full max-w-md border-red-200">
            <CardHeader>
              <CardTitle className="flex items-center text-red-700">
                <AlertCircle className="mr-2 h-5 w-5" />
                Something went wrong
              </CardTitle>
              <CardDescription>
                We could not complete that operation.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground break-words">
                {this.state.message}
              </p>
            </CardContent>
            <CardFooter className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => this.setState({ hasError: false, message: "" })}
              >
                Try Again
              </Button>
              <Button onClick={() => window.location.assign("/")}>
                Return Home
              </Button>
            </CardFooter>
          </Card>
        </div>
      )
    }
    return this.props.children
  }
}
