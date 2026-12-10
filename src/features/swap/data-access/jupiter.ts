// One-tap buy for "Scan before you buy": SOL -> scanned token through Jupiter.
// Jupiter's public swap API needs no key, so nothing secret ships in the APK.
// The app never holds a key: the wallet (MWA) signs, then the app broadcasts and confirms.

import {
  getBase58Decoder,
  getBase58Encoder,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
  type Transaction,
} from '@solana/kit'
import { mainnetRpc } from '@/features/wallet/data-access/mainnet-rpc'

const JUP_BASE = process.env.EXPO_PUBLIC_JUPITER_BASE_URL || 'https://lite-api.jup.ag/swap/v1'
export const SOL_MINT = 'So11111111111111111111111111111111111111112'
export const LAMPORTS_PER_SOL = 1_000_000_000n
// Headroom for network fee, priority fee and a possible new token account (rent).
export const FEE_HEADROOM_LAMPORTS = 3_000_000n
export const DEFAULT_SLIPPAGE_BPS = 100

export type JupQuote = {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  otherAmountThreshold: string
  slippageBps: number
  priceImpactPct: string
  routePlan: { swapInfo?: { label?: string } }[]
  [k: string]: unknown
}

async function fetchJson(url: string, init?: RequestInit, timeoutMs = 15000): Promise<unknown> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal })
    if (res.status === 429) throw new Error('Swap service is busy, try again in a moment.')
    if (!res.ok) throw new Error(`No swap route available (HTTP ${res.status}).`)
    return await res.json()
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw new Error('Swap service timed out.')
    throw e
  } finally {
    clearTimeout(t)
  }
}

export function solToLamports(sol: string): bigint {
  const [whole, frac = ''] = sol.trim().split('.')
  return BigInt(whole || '0') * LAMPORTS_PER_SOL + BigInt((frac + '000000000').slice(0, 9))
}

export function formatUnits(raw: string, decimals: number, maxFrac = 4): string {
  const v = BigInt(raw)
  const base = 10n ** BigInt(decimals)
  const whole = v / base
  const frac = (v % base).toString().padStart(decimals, '0').slice(0, maxFrac).replace(/0+$/, '')
  // Manual grouping: Hermes does not always group BigInt.toLocaleString.
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${grouped}${frac ? '.' + frac : ''}`
}

export async function getTokenDecimals(mint: string): Promise<number> {
  const { value } = await mainnetRpc.getTokenSupply(mint as never).send()
  return value.decimals
}

// Buy quote: SOL -> token.
export function getQuote(outputMint: string, lamports: bigint, slippageBps = DEFAULT_SLIPPAGE_BPS): Promise<JupQuote> {
  return quote(SOL_MINT, outputMint, lamports.toString(), slippageBps)
}

// Sell-back check: token -> SOL for the amount a buy would give. Read-only, nothing is signed.
export function getSellQuote(mint: string, rawTokenAmount: string): Promise<JupQuote> {
  return quote(mint, SOL_MINT, rawTokenAmount, DEFAULT_SLIPPAGE_BPS)
}

// Reference size for measuring price impact ourselves (Jupiter's priceImpactPct is often "0").
export const REF_LAMPORTS = 1_000_000n // 0.001 SOL

// Price impact in % = how much worse this quote's rate is than the tiny reference quote's rate.
export function measuredImpactPct(q: JupQuote, ref: JupQuote): number {
  const rate = Number(q.outAmount) / Number(q.inAmount)
  const refRate = Number(ref.outAmount) / Number(ref.inAmount)
  const fromRef = refRate > 0 ? (1 - rate / refRate) * 100 : 0
  const fromJup = Number(q.priceImpactPct) * 100 || 0
  return Math.max(0, fromRef, fromJup)
}

// % of SOL lost if you bought and sold straight back (fees + price impact both ways).
export function roundTripLossPct(buy: JupQuote, sell: JupQuote): number {
  return (1 - Number(sell.outAmount) / Number(buy.inAmount)) * 100
}

async function quote(inputMint: string, outputMint: string, amount: string, slippageBps: number): Promise<JupQuote> {
  const qs = new URLSearchParams({
    inputMint,
    outputMint,
    amount,
    slippageBps: String(slippageBps),
    restrictIntermediateTokens: 'true',
  })
  const q = (await fetchJson(`${JUP_BASE}/quote?${qs.toString()}`)) as JupQuote & { error?: string }
  if (!q || q.error || !q.outAmount) throw new Error('No swap route for this token right now.')
  return q
}

export function routeLabel(q: JupQuote): string {
  const labels = q.routePlan.map((r) => r.swapInfo?.label).filter(Boolean) as string[]
  return labels.length ? Array.from(new Set(labels)).join(' + ') : 'Jupiter'
}

export async function buildSwapTransaction(
  quote: JupQuote,
  userPublicKey: string,
): Promise<{ tx: Transaction; lastValidBlockHeight: bigint }> {
  const body = JSON.stringify({
    quoteResponse: quote,
    userPublicKey,
    wrapAndUnwrapSol: true,
    dynamicComputeUnitLimit: true,
    dynamicSlippage: false,
    // 'medium' came back as ~9 lamports and the network dropped the swap. veryHigh, capped at 0.0002 SOL.
    prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 200_000, priorityLevel: 'veryHigh' } },
  })
  const r = (await fetchJson(`${JUP_BASE}/swap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })) as { swapTransaction?: string; lastValidBlockHeight?: number }
  if (!r.swapTransaction) throw new Error('Swap service returned no transaction.')
  const tx = getTransactionDecoder().decode(getBase64Encoder().encode(r.swapTransaction))
  // Jupiter's blockhash is already ~30 blocks old (~47 s left). Opening the wallet and approving
  // can take longer, so stamp a fresh "confirmed" blockhash (~60 s) right before the wallet signs.
  // Safe: nobody has signed yet, the wallet is the only signer.
  const { value: fresh } = await mainnetRpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
  return { tx: withBlockhash(tx, fresh.blockhash), lastValidBlockHeight: fresh.lastValidBlockHeight }
}

// Overwrite the recent blockhash inside compiled message bytes (legacy or v0).
function withBlockhash(tx: Transaction, blockhash: string): Transaction {
  const msg = new Uint8Array(tx.messageBytes)
  let o = msg[0] & 0x80 ? 1 : 0 // v0 prefix
  o += 3 // header
  let keys = 0
  let shift = 0
  for (;;) {
    const b = msg[o++]
    keys |= (b & 0x7f) << shift
    if (!(b & 0x80)) break
    shift += 7
  }
  o += 32 * keys
  msg.set(getBase58Encoder().encode(blockhash), o)
  return { ...tx, messageBytes: msg as unknown as Transaction['messageBytes'] }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// The wallet only signs; we send it ourselves, rebroadcast every 2 s, and wait for "confirmed".
// Stops when the transaction lands, fails on-chain, or its blockhash expires (then nothing was spent).
export async function sendAndConfirmSwap(signed: Transaction, lastValidBlockHeight: bigint): Promise<string> {
  const wire = getBase64EncodedWireTransaction(signed)
  const signature = getSignatureFromTransaction(signed)
  // First send with preflight so a broken transaction fails fast with a real reason.
  try {
    await mainnetRpc
      .sendTransaction(wire, { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 0n })
      .send()
  } catch (e) {
    const code = (e as { cause?: { context?: { __code?: number } } }).cause?.context?.__code
    if (code === 7050008) throw new Error('The swap expired while the wallet was open. Nothing was spent, tap again.')
    if (code === 7050005) throw new Error('Not enough SOL for the network fee. Nothing was spent.')
    throw new Error(`Network rejected the swap before sending. Nothing was spent${code ? ` (code ${code})` : ''}.`)
  }
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    await sleep(2000)
    const { value } = await mainnetRpc.getSignatureStatuses([signature]).send()
    const st = value[0]
    if (st?.err) throw new Error('Swap failed on-chain. Only the network fee was spent.')
    if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return signature
    if (lastValidBlockHeight > 0n) {
      const height = await mainnetRpc.getBlockHeight({ commitment: 'confirmed' }).send()
      if (height > lastValidBlockHeight) throw new Error('Swap expired before it landed. Nothing was spent, try again.')
    }
    await mainnetRpc
      .sendTransaction(wire, { encoding: 'base64', skipPreflight: true, maxRetries: 0n })
      .send()
      .catch(() => {})
  }
  throw new Error(`Swap not confirmed yet. Check Solscan for ${signature.slice(0, 8)}...`)
}

export async function getSolBalance(owner: string): Promise<bigint> {
  const { value } = await mainnetRpc.getBalance(owner as never, { commitment: 'confirmed' }).send()
  return value
}

export const canAffordAmount = (balance: bigint, lamports: bigint) => balance >= lamports + FEE_HEADROOM_LAMPORTS

export async function assertCanAffordSwap(owner: string, lamports: bigint) {
  const balance = await getSolBalance(owner)
  if (balance < lamports + FEE_HEADROOM_LAMPORTS) {
    const need = Number(lamports + FEE_HEADROOM_LAMPORTS) / 1e9
    throw new Error(`Not enough SOL. You need about ${need.toFixed(3)} SOL including fees.`)
  }
}

export async function getMinContextSlot(): Promise<bigint> {
  return await mainnetRpc.getSlot({ commitment: 'confirmed' }).send()
}

export function signatureToString(sig: Uint8Array): string {
  return getBase58Decoder().decode(sig)
}
