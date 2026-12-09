export interface DefaultSecurityTip {
  title: string
  content: string
  priority: "low" | "medium" | "high"
}

export const DEFAULT_SECURITY_TIPS: DefaultSecurityTip[] = [
  {
    title: "Lock Unattended Workstations",
    content: "Always lock your computer when you step away from your desk.",
    priority: "medium",
  },
  {
    title: "Strong Passwords & Verified Sign-In",
    content: "Use strong, unique passwords and verified sign-in for your accounts.",
    priority: "high",
  },
  {
    title: "Verify Suspicious Emails & Links",
    content: "Be cautious of suspicious emails and verify sender addresses before clicking links.",
    priority: "high",
  },
  {
    title: "Report Suspicious Account Activity",
    content: "Report any suspicious attendance or account activities to IT security immediately.",
    priority: "medium",
  },
]
