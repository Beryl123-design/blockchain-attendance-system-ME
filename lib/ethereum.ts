import { ethers } from "ethers"
import attendanceRegistryAbi from "@/lib/attendance-registry-abi.json"
import firebaseConfig from "@/firebase-applet-config.json"

export interface AnchorResult {
  mode: "on-chain" | "off-chain-hash"
  anchored: boolean
  txHash: string | null
  blockNumber: number | null
  explorerUrl: string | null
  error?: string
}

export interface OnChainVerificationResult {
  checkedOnChain: boolean
  anchoredOnChain: boolean
  anchoredAt: string | null
  recorder: string | null
  explorerUrl: string | null
  error?: string
}

export interface BlockchainStatus {
  mode: "on-chain" | "read-only" | "off-chain-hash"
  network: string | null
  chainId: string | null
  contractAddress: string | null
  signerAddress: string | null
  totalAnchored: string | null
  explorerBaseUrl: string
  hint?: string | null
}

function cleanEnv(value: string | undefined, keyName?: string): string {
  let cleaned = (value || "").trim().replace(/^["']|["']$/g, "").trim()
  if (keyName && cleaned.toUpperCase().startsWith(`${keyName.toUpperCase()}=`)) {
    cleaned = cleaned.slice(keyName.length + 1).trim().replace(/^["']|["']$/g, "").trim()
  }
  return cleaned
}

function getRpcUrl(): string {
  const raw =
    cleanEnv(process.env.ETH_RPC_URL, "ETH_RPC_URL") ||
    cleanEnv(process.env.BLOCKCHAIN_RPC_URL, "BLOCKCHAIN_RPC_URL")
  if (!raw || /YOUR_[A-Z0-9_]+/i.test(raw)) return ""

  // If user pasted just the bare Alchemy API key, expand to Ethereum Sepolia HTTPS endpoint
  if (/^[A-Za-z0-9_-]{16,80}$/.test(raw) && !raw.includes("://")) {
    return `https://eth-sepolia.g.alchemy.com/v2/${raw}`
  }

  // If user accidentally copied the WebSockets URL instead of HTTPS, convert to HTTPS
  const normalized = raw.replace(/^wss:\/\//i, "https://").replace(/^ws:\/\//i, "http://")

  try {
    const parsed = new URL(normalized)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return ""
    return normalized
  } catch {
    return ""
  }
}

function getContractAddress(): string {
  const raw = cleanEnv(process.env.CONTRACT_ADDRESS, "CONTRACT_ADDRESS")
  if (!raw || /YourDeployed/i.test(raw)) return ""
  return raw
}

function getSignerPrivateKey(): string {
  const raw = cleanEnv(process.env.SIGNER_PRIVATE_KEY, "SIGNER_PRIVATE_KEY")
  if (!raw || /YourDedicated/i.test(raw)) return ""
  const prefixed = /^[0-9a-fA-F]{64}$/.test(raw) ? `0x${raw}` : raw
  return /^0x[0-9a-fA-F]{64}$/.test(prefixed) ? prefixed : ""
}

function getExplorerBaseUrl(): string {
  return (cleanEnv(process.env.ETH_CHAIN_EXPLORER_URL, "ETH_CHAIN_EXPLORER_URL") || "https://sepolia.etherscan.io").replace(
    /\/+$/,
    "",
  )
}

export function isValidBytes32(value: string): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test(value)
}

export function buildTxExplorerUrl(txHash: string | null | undefined): string | null {
  if (!txHash || !isValidBytes32(txHash)) return null
  return `${getExplorerBaseUrl()}/tx/${txHash}`
}

function getConfigState() {
  const rpcUrl = getRpcUrl()
  const contractAddress = getContractAddress()
  const privateKey = getSignerPrivateKey()
  const validAddress = Boolean(contractAddress && ethers.isAddress(contractAddress))

  return {
    readEnabled: Boolean(rpcUrl && validAddress),
    writeEnabled: Boolean(rpcUrl && validAddress && privateKey),
    rpcUrl,
    contractAddress: validAddress ? ethers.getAddress(contractAddress) : null,
  }
}

const SEPOLIA_FALLBACK_RPC_URLS = [
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://sepolia.gateway.tenderly.co",
  "https://1rpc.io/sepolia",
]

const RPC_COOLDOWN_MS = 5 * 60 * 1000
const providerCache = new Map<string, ethers.JsonRpcProvider>()
const rpcCooldownUntil = new Map<string, number>()

function getProviderForUrl(rpcUrl: string): ethers.JsonRpcProvider {
  const existing = providerCache.get(rpcUrl)
  if (existing) return existing

  const fetchReq = new ethers.FetchRequest(rpcUrl)
  fetchReq.timeout = 8000
  fetchReq.setHeader("Accept", "application/json")
  fetchReq.setHeader("Content-Type", "application/json")
  const provider = /sepolia/i.test(rpcUrl)
    ? (() => {
        const sepolia = ethers.Network.from("sepolia")
        return new ethers.JsonRpcProvider(fetchReq, sepolia, {
          staticNetwork: sepolia,
          batchMaxCount: 1,
        })
      })()
    : new ethers.JsonRpcProvider(fetchReq, undefined, {
        staticNetwork: true,
        batchMaxCount: 1,
      })

  providerCache.set(rpcUrl, provider)
  return provider
}

function getCandidateRpcUrls(primaryRpcUrl: string): string[] {
  const allUrls = [primaryRpcUrl]
  if (/sepolia/i.test(primaryRpcUrl)) {
    for (const fallback of SEPOLIA_FALLBACK_RPC_URLS) {
      if (!allUrls.includes(fallback)) allUrls.push(fallback)
    }
  }
  const now = Date.now()
  const healthy = allUrls.filter((url) => (rpcCooldownUntil.get(url) ?? 0) <= now)
  const coolingDown = allUrls.filter((url) => (rpcCooldownUntil.get(url) ?? 0) > now)
  return [...healthy, ...coolingDown]
}

function isRetriableRpcError(error: unknown): boolean {
  const errObj = error as { code?: string; info?: { responseStatus?: string }; message?: string }
  const code = errObj?.code || ""
  if (code === "CALL_EXCEPTION" || code === "INSUFFICIENT_FUNDS" || code === "NONCE_EXPIRED") {
    return false
  }
  const combined = `${code} ${errObj?.info?.responseStatus || ""} ${errObj?.message || ""}`
  return /SERVER_ERROR|TIMEOUT|NETWORK_ERROR|500|502|503|504|429|fetch failed|ETIMEDOUT|ECONNRESET/i.test(combined)
}

async function withRpcFailover<T>(
  primaryRpcUrl: string,
  operation: (provider: ethers.JsonRpcProvider, rpcUrl: string) => Promise<T>,
): Promise<T> {
  const candidates = getCandidateRpcUrls(primaryRpcUrl)
  let lastError: unknown
  for (let i = 0; i < candidates.length; i++) {
    const candidateUrl = candidates[i]
    try {
      const result = await operation(getProviderForUrl(candidateUrl), candidateUrl)
      rpcCooldownUntil.delete(candidateUrl)
      return result
    } catch (error) {
      lastError = error
      const hasNext = i < candidates.length - 1
      if (!hasNext || !isRetriableRpcError(error)) {
        throw error
      }
      rpcCooldownUntil.set(candidateUrl, Date.now() + RPC_COOLDOWN_MS)
    }
  }
  throw lastError
}

/**
 * Verifies a Firebase Auth ID token via Firebase Identity Toolkit without requiring Admin IAM permissions.
 */
export async function verifyFirebaseBearerToken(
  authHeader: string | null,
): Promise<{ uid: string; email: string } | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null
  const idToken = authHeader.slice(7).trim()
  if (!idToken || idToken.length > 4096) return null

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        cache: "no-store",
      },
    )
    if (!res.ok) return null
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean }>
    }
    const user = data.users?.[0]
    if (!user?.localId || user.disabled) return null
    return { uid: user.localId, email: user.email || "" }
  } catch {
    return null
  }
}

export async function anchorAttendanceHashOnChain(recordHash: string): Promise<AnchorResult> {
  if (!isValidBytes32(recordHash)) {
    return {
      mode: "off-chain-hash",
      anchored: false,
      txHash: null,
      blockNumber: null,
      explorerUrl: null,
      error: "Record hash must be a 0x-prefixed 32-byte hex string",
    }
  }

  const { writeEnabled, rpcUrl, contractAddress } = getConfigState()
  const privateKey = getSignerPrivateKey()
  if (!writeEnabled || !rpcUrl || !contractAddress || !privateKey) {
    return {
      mode: "off-chain-hash",
      anchored: false,
      txHash: null,
      blockNumber: null,
      explorerUrl: null,
    }
  }

  try {
    return await withRpcFailover(rpcUrl, async (provider) => {
      const signer = new ethers.Wallet(privateKey, provider)
      const contract = new ethers.Contract(contractAddress, attendanceRegistryAbi, signer)
      const tx = await contract.recordAttendance(recordHash)
      const receipt = await tx.wait(1)
      const txHash: string = receipt?.hash || tx.hash
      return {
        mode: "on-chain",
        anchored: true,
        txHash,
        blockNumber: receipt?.blockNumber ?? null,
        explorerUrl: buildTxExplorerUrl(txHash),
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "On-chain anchoring failed"
    console.error("Ethereum anchor error:", message)
    return {
      mode: "off-chain-hash",
      anchored: false,
      txHash: null,
      blockNumber: null,
      explorerUrl: null,
      error: message,
    }
  }
}

export async function verifyAttendanceHashOnChain(
  recordHash: string,
  txHash: string | null = null,
): Promise<OnChainVerificationResult> {
  const explorerUrl = buildTxExplorerUrl(txHash)
  if (!isValidBytes32(recordHash)) {
    return {
      checkedOnChain: false,
      anchoredOnChain: false,
      anchoredAt: null,
      recorder: null,
      explorerUrl,
      error: "Invalid record hash format",
    }
  }

  const { readEnabled, rpcUrl, contractAddress } = getConfigState()
  if (!readEnabled || !rpcUrl || !contractAddress) {
    return {
      checkedOnChain: false,
      anchoredOnChain: false,
      anchoredAt: null,
      recorder: null,
      explorerUrl,
    }
  }

  try {
    return await withRpcFailover(rpcUrl, async (provider) => {
      const contract = new ethers.Contract(contractAddress, attendanceRegistryAbi, provider)
      const [anchored, timestamp, recorder] = (await contract.verifyAttendance(recordHash)) as [
        boolean,
        bigint,
        string,
      ]
      const tsNumber = Number(timestamp)
      return {
        checkedOnChain: true,
        anchoredOnChain: Boolean(anchored),
        anchoredAt: anchored && tsNumber > 0 ? new Date(tsNumber * 1000).toISOString() : null,
        recorder: anchored ? recorder : null,
        explorerUrl,
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "On-chain verification failed"
    console.error("Ethereum verify error:", message)
    return {
      checkedOnChain: false,
      anchoredOnChain: false,
      anchoredAt: null,
      recorder: null,
      explorerUrl,
      error: message,
    }
  }
}

function getSafeRpcHost(rpcUrl: string): string {
  try {
    return new URL(rpcUrl).hostname
  } catch {
    return "invalid-url"
  }
}

function classifyRpcError(error: unknown, rpcUrl: string): string {
  const host = getSafeRpcHost(rpcUrl)
  const errObj = error as {
    code?: string
    shortMessage?: string
    info?: { responseStatus?: string; responseBody?: string }
    error?: { message?: string; code?: number }
  }
  const status = errObj?.info?.responseStatus || ""
  const rpcMsg = errObj?.error?.message || ""
  const combined = `${status} ${rpcMsg} ${errObj?.shortMessage || ""} ${errObj?.code || ""}`

  if (/401|403|unauthorized|forbidden|must be authenticated|api key|not enabled|invalid key/i.test(combined)) {
    return `Alchemy (${host}) rejected the request (${status || "401/403"}). Verify your API key and confirm Ethereum Sepolia is enabled in Alchemy.`
  }
  if (/404|not found/i.test(status)) {
    return `RPC endpoint on ${host} returned 404 Not Found. Confirm ETH_RPC_URL uses the full format https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY.`
  }
  if (/400|bad request/i.test(status)) {
    return `RPC endpoint on ${host} returned 400 Bad Request. Confirm ETH_RPC_URL is your Ethereum Sepolia HTTPS URL from Alchemy.`
  }
  if (/BAD_DATA|could not decode|0x\b/i.test(combined)) {
    return `Connected to ${host}, but no AttendanceRegistry contract responded at this address. Confirm ETH_RPC_URL is Ethereum Sepolia (eth-sepolia).`
  }
  if (/429|rate limit|compute units/i.test(combined)) {
    return `RPC rate limit reached on ${host}. Try refreshing in a moment.`
  }
  if (/method not found|-32601/i.test(combined)) {
    return `Endpoint ${host} does not support Ethereum JSON-RPC. Make sure ETH_RPC_URL is Ethereum Sepolia (not Solana).`
  }
  const safeCode = [status, errObj?.code, rpcMsg].filter(Boolean).join(" — ").slice(0, 140)
  return safeCode
    ? `Unable to reach AttendanceRegistry via ${host} (${safeCode}).`
    : `Unable to reach AttendanceRegistry via ${host}.`
}

export async function getEthereumStatus(): Promise<BlockchainStatus> {
  const { readEnabled, writeEnabled, rpcUrl, contractAddress } = getConfigState()
  const explorerBaseUrl = getExplorerBaseUrl()

  if (!readEnabled || !rpcUrl || !contractAddress) {
    const hint = !rpcUrl
      ? "ETH_RPC_URL is missing or not a valid Ethereum Sepolia HTTPS URL."
      : "CONTRACT_ADDRESS is missing or not a valid 0x Ethereum address."
    return {
      mode: "off-chain-hash",
      network: null,
      chainId: null,
      contractAddress,
      signerAddress: null,
      totalAnchored: null,
      explorerBaseUrl,
      hint,
    }
  }

  try {
    return await withRpcFailover(rpcUrl, async (provider, activeUrl) => {
      const chainIdHex = (await provider.send("eth_chainId", [])) as string
      const liveChainId = Number.parseInt(chainIdHex, 16)
      if (!Number.isFinite(liveChainId)) {
        throw new Error("Invalid chainId returned by RPC")
      }
      if (liveChainId !== 11155111) {
        const host = getSafeRpcHost(activeUrl)
        return {
          mode: "off-chain-hash",
          network: null,
          chainId: String(liveChainId),
          contractAddress,
          signerAddress: null,
          totalAnchored: null,
          explorerBaseUrl,
          hint: `ETH_RPC_URL (${host}) connected to Chain ID ${liveChainId}, not Ethereum Sepolia (11155111). Copy the Ethereum Sepolia HTTPS URL from Alchemy.`,
        }
      }

      const contract = new ethers.Contract(contractAddress, attendanceRegistryAbi, provider)
      const total = (await contract.totalAnchored()) as bigint
      const privateKey = getSignerPrivateKey()
      const signerAddress = writeEnabled && privateKey ? new ethers.Wallet(privateKey).address : null
      return {
        mode: writeEnabled ? "on-chain" : "read-only",
        network: "sepolia",
        chainId: String(liveChainId),
        contractAddress,
        signerAddress,
        totalAnchored: total.toString(),
        explorerBaseUrl,
        hint: writeEnabled ? null : "Read-only mode: add a valid 64-hex SIGNER_PRIVATE_KEY to anchor new check-ins.",
      }
    })
  } catch (error) {
    const hint = classifyRpcError(error, rpcUrl)
    console.error("Ethereum status error:", hint)
    return {
      mode: "off-chain-hash",
      network: null,
      chainId: null,
      contractAddress,
      signerAddress: null,
      totalAnchored: null,
      explorerBaseUrl,
      hint,
    }
  }
}
