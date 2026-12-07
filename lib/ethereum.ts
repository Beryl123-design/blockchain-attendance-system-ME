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
}

function cleanEnv(value: string | undefined): string {
  return (value || "").trim().replace(/^["']|["']$/g, "").trim()
}

function getRpcUrl(): string {
  return cleanEnv(process.env.ETH_RPC_URL || process.env.BLOCKCHAIN_RPC_URL)
}

function getContractAddress(): string {
  return cleanEnv(process.env.CONTRACT_ADDRESS)
}

function getSignerPrivateKey(): string {
  const raw = cleanEnv(process.env.SIGNER_PRIVATE_KEY)
  if (!raw) return ""
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return `0x${raw}`
  return raw
}

function getExplorerBaseUrl(): string {
  return (cleanEnv(process.env.ETH_CHAIN_EXPLORER_URL) || "https://sepolia.etherscan.io").replace(/\/+$/, "")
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

let cachedProvider: ethers.JsonRpcProvider | null = null
let cachedRpcUrl: string | null = null

function getProvider(): ethers.JsonRpcProvider | null {
  const { readEnabled, rpcUrl } = getConfigState()
  if (!readEnabled) return null

  if (!cachedProvider || cachedRpcUrl !== rpcUrl) {
    cachedProvider = new ethers.JsonRpcProvider(rpcUrl)
    cachedRpcUrl = rpcUrl
  }
  return cachedProvider
}

function getReadOnlyContract(): ethers.Contract | null {
  const { readEnabled, contractAddress } = getConfigState()
  const provider = getProvider()
  if (!readEnabled || !contractAddress || !provider) return null
  return new ethers.Contract(contractAddress, attendanceRegistryAbi, provider)
}

function getWritableContract(): { contract: ethers.Contract; signer: ethers.Wallet } | null {
  const { writeEnabled, contractAddress } = getConfigState()
  const provider = getProvider()
  const privateKey = getSignerPrivateKey()
  if (!writeEnabled || !contractAddress || !provider || !privateKey) return null

  const signer = new ethers.Wallet(privateKey, provider)
  const contract = new ethers.Contract(contractAddress, attendanceRegistryAbi, signer)
  return { contract, signer }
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
    const data = (await res.json()) as { users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }> }
    const user = data.users?.[0]
    if (!user?.localId || !user.emailVerified) return null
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

  const writable = getWritableContract()
  if (!writable) {
    return {
      mode: "off-chain-hash",
      anchored: false,
      txHash: null,
      blockNumber: null,
      explorerUrl: null,
    }
  }

  try {
    const tx = await writable.contract.recordAttendance(recordHash)
    const receipt = await tx.wait(1)
    const txHash: string = receipt?.hash || tx.hash
    return {
      mode: "on-chain",
      anchored: true,
      txHash,
      blockNumber: receipt?.blockNumber ?? null,
      explorerUrl: buildTxExplorerUrl(txHash),
    }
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

  const contract = getReadOnlyContract()
  if (!contract) {
    return {
      checkedOnChain: false,
      anchoredOnChain: false,
      anchoredAt: null,
      recorder: null,
      explorerUrl,
    }
  }

  try {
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

export async function getEthereumStatus(): Promise<BlockchainStatus> {
  const { readEnabled, writeEnabled, contractAddress } = getConfigState()
  const provider = getProvider()
  const contract = getReadOnlyContract()
  const explorerBaseUrl = getExplorerBaseUrl()

  if (!readEnabled || !provider || !contract) {
    return {
      mode: "off-chain-hash",
      network: null,
      chainId: null,
      contractAddress,
      signerAddress: null,
      totalAnchored: null,
      explorerBaseUrl,
    }
  }

  try {
    const [network, total] = await Promise.all([
      provider.getNetwork(),
      contract.totalAnchored() as Promise<bigint>,
    ])
    const writable = getWritableContract()
    return {
      mode: writeEnabled ? "on-chain" : "read-only",
      network: network.name,
      chainId: network.chainId.toString(),
      contractAddress,
      signerAddress: writable ? writable.signer.address : null,
      totalAnchored: total.toString(),
      explorerBaseUrl,
    }
  } catch (error) {
    console.error("Ethereum status error:", error)
    return {
      mode: "off-chain-hash",
      network: null,
      chainId: null,
      contractAddress,
      signerAddress: null,
      totalAnchored: null,
      explorerBaseUrl,
    }
  }
}
