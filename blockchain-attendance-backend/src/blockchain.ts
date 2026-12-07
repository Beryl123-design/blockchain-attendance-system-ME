import { ethers } from "ethers";
import attendanceRegistryAbi from "./abi/AttendanceRegistry.abi.json";

export interface AnchorResult {
  mode: "on-chain" | "off-chain-hash";
  anchored: boolean;
  txHash: string | null;
  blockNumber: number | null;
  explorerUrl: string | null;
  error?: string;
}

export interface OnChainVerificationResult {
  checkedOnChain: boolean;
  anchoredOnChain: boolean;
  anchoredAt: string | null;
  recorder: string | null;
  explorerUrl: string | null;
  error?: string;
}

export interface BlockchainStatus {
  mode: "on-chain" | "read-only" | "off-chain-hash";
  network: string | null;
  chainId: string | null;
  contractAddress: string | null;
  signerAddress: string | null;
  totalAnchored: string | null;
}

function getRpcUrl(): string {
  return (process.env.ETH_RPC_URL || process.env.BLOCKCHAIN_RPC_URL || "").trim();
}

function getContractAddress(): string {
  return (process.env.CONTRACT_ADDRESS || "").trim();
}

function getSignerPrivateKey(): string {
  return (process.env.SIGNER_PRIVATE_KEY || "").trim();
}

function getExplorerBaseUrl(): string {
  return (process.env.ETH_CHAIN_EXPLORER_URL || "https://sepolia.etherscan.io").replace(/\/+$/, "");
}

function isValidBytes32(value: string): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test(value);
}

export function getBlockchainConfigState() {
  const rpcUrl = getRpcUrl();
  const contractAddress = getContractAddress();
  const privateKey = getSignerPrivateKey();
  const hasValidAddress = Boolean(contractAddress && ethers.isAddress(contractAddress));

  return {
    readEnabled: Boolean(rpcUrl && hasValidAddress),
    writeEnabled: Boolean(rpcUrl && hasValidAddress && privateKey),
    rpcUrl,
    contractAddress: hasValidAddress ? ethers.getAddress(contractAddress) : null,
  };
}

let cachedProvider: ethers.JsonRpcProvider | null = null;
let cachedRpcUrl: string | null = null;

function getProvider(): ethers.JsonRpcProvider | null {
  const { readEnabled, rpcUrl } = getBlockchainConfigState();
  if (!readEnabled) return null;

  if (!cachedProvider || cachedRpcUrl !== rpcUrl) {
    cachedProvider = new ethers.JsonRpcProvider(rpcUrl);
    cachedRpcUrl = rpcUrl;
  }
  return cachedProvider;
}

function getReadOnlyContract(): ethers.Contract | null {
  const { readEnabled, contractAddress } = getBlockchainConfigState();
  const provider = getProvider();
  if (!readEnabled || !contractAddress || !provider) return null;
  return new ethers.Contract(contractAddress, attendanceRegistryAbi, provider);
}

function getWritableContract(): { contract: ethers.Contract; signer: ethers.Wallet } | null {
  const { writeEnabled, contractAddress } = getBlockchainConfigState();
  const provider = getProvider();
  const privateKey = getSignerPrivateKey();
  if (!writeEnabled || !contractAddress || !provider || !privateKey) return null;

  const signer = new ethers.Wallet(privateKey, provider);
  const contract = new ethers.Contract(contractAddress, attendanceRegistryAbi, signer);
  return { contract, signer };
}

export function buildTxExplorerUrl(txHash: string | null): string | null {
  if (!txHash || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) return null;
  return `${getExplorerBaseUrl()}/tx/${txHash}`;
}

/**
 * Anchors a 32-byte SHA-256 attendance hash onto AttendanceRegistry.sol via Alchemy/RPC.
 * Gracefully falls back to off-chain-hash mode if blockchain env vars are not configured.
 */
export async function anchorAttendanceHash(recordHash: string): Promise<AnchorResult> {
  if (!isValidBytes32(recordHash)) {
    return {
      mode: "off-chain-hash",
      anchored: false,
      txHash: null,
      blockNumber: null,
      explorerUrl: null,
      error: "Record hash must be a 0x-prefixed 32-byte hex string",
    };
  }

  const writable = getWritableContract();
  if (!writable) {
    return {
      mode: "off-chain-hash",
      anchored: false,
      txHash: null,
      blockNumber: null,
      explorerUrl: null,
    };
  }

  try {
    const tx = await writable.contract.recordAttendance(recordHash);
    const receipt = await tx.wait(1);
    const txHash: string = receipt?.hash || tx.hash;

    return {
      mode: "on-chain",
      anchored: true,
      txHash,
      blockNumber: receipt?.blockNumber ?? null,
      explorerUrl: buildTxExplorerUrl(txHash),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "On-chain anchoring failed";
    console.error("Blockchain anchor error:", message);
    return {
      mode: "off-chain-hash",
      anchored: false,
      txHash: null,
      blockNumber: null,
      explorerUrl: null,
      error: message,
    };
  }
}

/**
 * Verifies whether a 32-byte SHA-256 attendance hash exists on-chain.
 */
export async function verifyAttendanceHashOnChain(
  recordHash: string,
  txHash: string | null = null,
): Promise<OnChainVerificationResult> {
  const explorerUrl = buildTxExplorerUrl(txHash);

  if (!isValidBytes32(recordHash)) {
    return {
      checkedOnChain: false,
      anchoredOnChain: false,
      anchoredAt: null,
      recorder: null,
      explorerUrl,
      error: "Invalid record hash format",
    };
  }

  const contract = getReadOnlyContract();
  if (!contract) {
    return {
      checkedOnChain: false,
      anchoredOnChain: false,
      anchoredAt: null,
      recorder: null,
      explorerUrl,
    };
  }

  try {
    const [anchored, timestamp, recorder] = (await contract.verifyAttendance(recordHash)) as [
      boolean,
      bigint,
      string,
    ];
    const tsNumber = Number(timestamp);
    return {
      checkedOnChain: true,
      anchoredOnChain: Boolean(anchored),
      anchoredAt: anchored && tsNumber > 0 ? new Date(tsNumber * 1000).toISOString() : null,
      recorder: anchored ? recorder : null,
      explorerUrl,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "On-chain verification failed";
    console.error("Blockchain verify error:", message);
    return {
      checkedOnChain: false,
      anchoredOnChain: false,
      anchoredAt: null,
      recorder: null,
      explorerUrl,
      error: message,
    };
  }
}

/**
 * Returns safe runtime diagnostics for the Ethereum anchoring integration (never leaks private keys or RPC secrets).
 */
export async function getBlockchainStatus(): Promise<BlockchainStatus> {
  const { readEnabled, writeEnabled, contractAddress } = getBlockchainConfigState();
  const provider = getProvider();
  const contract = getReadOnlyContract();

  if (!readEnabled || !provider || !contract) {
    return {
      mode: "off-chain-hash",
      network: null,
      chainId: null,
      contractAddress,
      signerAddress: null,
      totalAnchored: null,
    };
  }

  try {
    const [network, total] = await Promise.all([
      provider.getNetwork(),
      contract.totalAnchored() as Promise<bigint>,
    ]);
    const writable = getWritableContract();
    return {
      mode: writeEnabled ? "on-chain" : "read-only",
      network: network.name,
      chainId: network.chainId.toString(),
      contractAddress,
      signerAddress: writable ? writable.signer.address : null,
      totalAnchored: total.toString(),
    };
  } catch (error) {
    console.error("Blockchain status error:", error);
    return {
      mode: "off-chain-hash",
      network: null,
      chainId: null,
      contractAddress,
      signerAddress: null,
      totalAnchored: null,
    };
  }
}
