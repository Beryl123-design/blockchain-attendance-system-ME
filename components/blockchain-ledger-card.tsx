"use client"

import { useState, useEffect, useCallback } from "react"
import { ExternalLink, RefreshCw, ShieldCheck, Link2 } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { getBlockchainStatus } from "@/lib/api-client"

interface BlockchainStatusState {
  mode: "on-chain" | "read-only" | "off-chain-hash"
  network: string | null
  chainId: string | null
  contractAddress: string | null
  signerAddress: string | null
  totalAnchored: string | null
  explorerBaseUrl: string
  hint?: string | null
}

function shortenAddress(address: string | null): string {
  if (!address || address.length < 12) return address || "-"
  return `${address.slice(0, 8)}...${address.slice(-6)}`
}

export function BlockchainLedgerCard() {
  const [status, setStatus] = useState<BlockchainStatusState | null>(null)
  const [loading, setLoading] = useState(true)

  const fetchStatus = useCallback(async () => {
    setLoading(true)
    try {
      const data = await getBlockchainStatus()
      setStatus(data)
    } catch (error) {
      console.error("Failed to fetch blockchain status:", error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchStatus()
  }, [fetchStatus])

  const isOnChain = status?.mode === "on-chain"
  const isReadOnly = status?.mode === "read-only"
  const explorerBase = (status?.explorerBaseUrl || "https://sepolia.etherscan.io").replace(/\/+$/, "")
  const contractUrl = status?.contractAddress ? `${explorerBase}/address/${status.contractAddress}` : null

  return (
    <Card className="border-steel-blue/40">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base text-navy">
              <Link2 className="h-4 w-4 text-steel-blue" />
              Ethereum Attendance Registry
            </CardTitle>
            <CardDescription>
              Live smart-contract anchoring for cryptographic attendance hashes
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {loading ? (
              <Badge variant="outline" className="text-xs">
                Checking...
              </Badge>
            ) : isOnChain ? (
              <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                <ShieldCheck className="mr-1 h-3.5 w-3.5" />
                Live on {status?.network === "sepolia" ? "Ethereum Sepolia" : status?.network || "Ethereum"}
              </Badge>
            ) : isReadOnly ? (
              <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">Read-Only Verification</Badge>
            ) : (
              <Badge variant="outline" className="text-xs text-muted-foreground">
                Off-Chain SHA-256 Mode
              </Badge>
            )}
            <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => void fetchStatus()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-xs text-muted-foreground">Smart Contract</p>
            {status?.contractAddress && contractUrl ? (
              <a
                href={contractUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-medium text-steel-blue hover:underline"
              >
                {shortenAddress(status.contractAddress)}
                <ExternalLink className="h-3 w-3" />
              </a>
            ) : (
              <p className="mt-1 text-xs font-medium text-muted-foreground">Not configured</p>
            )}
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-xs text-muted-foreground">On-Chain Anchored Records</p>
            <p className="mt-1 text-lg font-bold text-navy">
              {status?.totalAnchored !== null && status?.totalAnchored !== undefined ? status.totalAnchored : "0"}
            </p>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-xs text-muted-foreground">Network & Signer</p>
            <p className="mt-1 text-xs font-medium text-navy truncate">
              {status?.chainId ? `Chain ID ${status.chainId}` : "Local SHA-256"}
            </p>
            {status?.signerAddress && (
              <p className="font-mono text-[11px] text-muted-foreground truncate" title={status.signerAddress}>
                Recorder: {shortenAddress(status.signerAddress)}
              </p>
            )}
          </div>
        </div>
        {!loading && status?.hint && (
          <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {status.hint}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
