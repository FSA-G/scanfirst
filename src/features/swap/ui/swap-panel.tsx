// "Buy with SOL" panel shown under a scan verdict. A guarded buy, not a trading screen:
//   filtered -> no swap at all
//   others   -> tap 1 shows a review summary, tap 2 opens the wallet
//   danger   -> the review carries a last warning in red
// Guards (all numbers are Jupiter quotes, labelled as such):
//   - price impact measured against a tiny 0.001 SOL reference quote
//   - safe size: amounts with impact >= 1% are marked thin; default = largest safe one
//   - sell-back check: token -> SOL quote for what you would get, shows round-trip loss
//   - minimum received re-checked right before signing; if it got worse, stop and re-review
// The wallet app (Phantom/Solflare via MWA) shows the final approval screen.

import { useEffect, useState } from 'react'
import { Linking, Text, TouchableOpacity, View } from 'react-native'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import {
  assertCanAffordSwap,
  buildSwapTransaction,
  canAffordAmount,
  formatUnits,
  getSolBalance,
  getQuote,
  getSellQuote,
  getTokenDecimals,
  measuredImpactPct,
  REF_LAMPORTS,
  roundTripLossPct,
  routeLabel,
  sendAndConfirmSwap,
  solToLamports,
  type JupQuote,
} from '../data-access/jupiter'
import { F, G, glassCard, tabular } from '@/features/shell/ui/glass'

const AMOUNTS = ['0.01', '0.05', '0.1']
const SAFE_IMPACT_PCT = 1
const HIGH_LOSS_PCT = 10
type Band = 'clear' | 'caution' | 'danger' | 'filtered'

function errText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e ?? '')
  if (/declin|reject|cancel/i.test(msg)) return 'You cancelled the swap in your wallet.'
  return msg || 'Swap failed.'
}

const pct = (v: number) => (v < 0.01 ? '<0.01' : v.toFixed(2))

export function SwapPanel({ mint, band, symbol }: { mint: string; band: Band; symbol: string | null }) {
  const wallet = useMobileWallet()
  const [amount, setAmount] = useState(AMOUNTS[0])
  const [quotes, setQuotes] = useState<Record<string, JupQuote>>({})
  const [impacts, setImpacts] = useState<Record<string, number>>({})
  const [decimals, setDecimals] = useState<number | null>(null)
  const [sell, setSell] = useState<JupQuote | 'none' | null>(null)
  const [busy, setBusy] = useState<'quote' | 'swap' | 'confirm' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [review, setReview] = useState(false)
  const [balance, setBalance] = useState<bigint | null>(null)
  const [userPicked, setUserPicked] = useState(false)

  const onMainnet = wallet.chain === 'solana:mainnet'
  const ticker = symbol ? `$${symbol}` : 'tokens'
  const quote = quotes[amount] ?? null
  const owner = wallet.account?.address ?? null
  // Unknown balance (no wallet yet) never blocks; the final check runs again before signing.
  const affordable = (a: string) => balance === null || canAffordAmount(balance, solToLamports(a))

  // Wallet SOL balance, refreshed per token and after a swap lands.
  useEffect(() => {
    if (!owner) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional reset when the inputs change
      setBalance(null)
      return
    }
    let cancelled = false
    getSolBalance(owner)
      .then((b) => !cancelled && setBalance(b))
      .catch(() => !cancelled && setBalance(null))
    return () => {
      cancelled = true
    }
  }, [owner, mint, signature])

  // Default size: largest one that is both safe (impact < 1%) and affordable;
  // otherwise the smallest affordable one; otherwise the smallest with a route.
  useEffect(() => {
    if (userPicked) return
    const routed = AMOUNTS.filter((a) => quotes[a])
    if (!routed.length) return
    const ok = routed.filter(affordable)
    const safe = ok.filter((a) => impacts[a] < SAFE_IMPACT_PCT)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional reset when the inputs change
    setAmount(safe.length ? safe[safe.length - 1] : (ok[0] ?? routed[0]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotes, impacts, balance, userPicked])

  // Load: reference quote + one quote per amount + decimals, then pick the largest safe size.
  useEffect(() => {
    if (band === 'filtered') return
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional reset when the inputs change
    setBusy('quote')
    setError(null)
    setQuotes({})
    setImpacts({})
    setReview(false)
    setUserPicked(false)
    ;(async () => {
      try {
        const [ref, d, ...settled] = await Promise.all([
          getQuote(mint, REF_LAMPORTS).catch(() => null),
          getTokenDecimals(mint),
          ...AMOUNTS.map((a) => getQuote(mint, solToLamports(a)).catch(() => null)),
        ])
        if (cancelled) return
        const qs: Record<string, JupQuote> = {}
        const im: Record<string, number> = {}
        AMOUNTS.forEach((a, i) => {
          const q = settled[i] as JupQuote | null
          if (!q) return
          qs[a] = q
          im[a] = ref ? measuredImpactPct(q, ref as JupQuote) : Number(q.priceImpactPct) * 100 || 0
        })
        if (!Object.keys(qs).length) throw new Error('No swap route for this token right now.')
        setDecimals(d as number)
        setQuotes(qs)
        setImpacts(im)
      } catch (e) {
        if (!cancelled) setError(errText(e))
      } finally {
        if (!cancelled) setBusy(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [mint, band])

  // Sell-back check for the selected size.
  useEffect(() => {
    if (!quote) return
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional reset when the inputs change
    setSell(null)
    getSellQuote(mint, quote.outAmount)
      .then((s) => !cancelled && setSell(s))
      .catch(() => !cancelled && setSell('none'))
    return () => {
      cancelled = true
    }
  }, [mint, quote])

  if (band === 'filtered') {
    return (
      <View style={box}>
        <Text style={{ ...F.regular, color: G.muted, fontSize: 13 }}>Buying is disabled for filtered tokens.</Text>
      </View>
    )
  }

  const buy = async () => {
    if (!review) {
      setReview(true)
      return
    }
    if (!quote) return
    setBusy('swap')
    setError(null)
    setSignature(null)
    try {
      const account = wallet.account ?? (await wallet.connect())
      if (!account) throw new Error('Connect a wallet first.')
      const lamports = solToLamports(amount)
      await assertCanAffordSwap(account.address, lamports)
      // Re-quote right before building so the route and blockhash are fresh,
      // then make sure the minimum you reviewed still holds.
      const fresh = await getQuote(mint, lamports)
      if (BigInt(fresh.otherAmountThreshold) * 100n < BigInt(quote.otherAmountThreshold) * 99n) {
        setQuotes((prev) => ({ ...prev, [amount]: fresh }))
        setReview(false)
        throw new Error('Price moved down since you reviewed. Check the new numbers and tap again.')
      }
      const { tx, lastValidBlockHeight } = await buildSwapTransaction(fresh, account.address)
      // Wallet signs only; ScanFirst sends, rebroadcasts and waits for confirmation itself.
      const signed = await wallet.signTransactions(tx)
      setBusy('confirm')
      const sig = await sendAndConfirmSwap(signed, lastValidBlockHeight)
      setSignature(sig)
      setReview(false)
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(null)
    }
  }

  const minOut = quote && decimals !== null ? formatUnits(quote.otherAmountThreshold, decimals) : null
  const out = quote && decimals !== null ? formatUnits(quote.outAmount, decimals) : null
  const impact = quote ? (impacts[amount] ?? null) : null
  const thin = impact !== null && impact >= SAFE_IMPACT_PCT
  const sellBack = sell && sell !== 'none' ? formatUnits(sell.outAmount, 9) : null
  const loss = quote && sell && sell !== 'none' ? roundTripLossPct(quote, sell) : null
  const btnColor = band === 'danger' ? '#DC2626' : band === 'caution' ? '#F59E0B' : G.accent
  const btnText = band === 'danger' ? '#FFFFFF' : G.onAccent
  const cantPay = !affordable(amount)
  const balText = balance !== null ? formatUnits(balance.toString(), 9) : null
  // Reviewing is free and always allowed; only opening the wallet needs enough SOL.
  const blocked = !onMainnet || !quote || busy !== null || (review && cantPay)
  const btnLabel = !onMainnet
    ? 'Switch to Mainnet in Settings'
    : review && cantPay && busy === null
      ? `Not enough SOL for ${amount} SOL + fees`
      : busy === 'swap'
        ? 'Waiting for wallet...'
        : busy === 'confirm'
          ? 'Confirming on Solana...'
          : !review
            ? `Review buy with ${amount} SOL`
            : band === 'danger'
              ? `Buy anyway: open wallet (${amount} SOL)`
              : `Confirm: open wallet (${amount} SOL)`

  return (
    <View style={box}>
      <Text style={{ ...F.bold, color: G.text, fontSize: 17, lineHeight: 23 }}>Buy {ticker} with SOL</Text>
      <Text style={{ ...F.regular, color: G.faint, fontSize: 11 }}>
        Swap price and route by Jupiter. Your wallet signs, then ScanFirst sends it and waits for confirmation.
      </Text>
      <Text style={{ ...F.regular, color: G.faint, fontSize: 11 }}>
        Token safety scan: <Text style={F.semibold}>Data by CoinGecko API</Text>
      </Text>

      {band === 'caution' && (
        <Text style={{ ...F.medium, color: G.caution, fontSize: 13, lineHeight: 19 }}>
          This token needs care. Only buy what you can afford to lose.
        </Text>
      )}
      {band === 'danger' && (
        <Text style={{ ...F.semibold, color: G.danger, fontSize: 13, lineHeight: 19 }}>
          This token scored DANGEROUS. You may not be able to sell it.
        </Text>
      )}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {AMOUNTS.map((a) => {
          const isThin = impacts[a] !== undefined && impacts[a] >= SAFE_IMPACT_PCT
          const noRoute = busy !== 'quote' && Object.keys(quotes).length > 0 && !quotes[a]
          const lowBal = !affordable(a)
          return (
            <TouchableOpacity
              key={a}
              disabled={busy !== null || noRoute}
              onPress={() => {
                setAmount(a)
                setUserPicked(true)
                setReview(false)
              }}
              style={{
                flex: 1,
                paddingVertical: 8,
                borderRadius: 10,
                alignItems: 'center',
                backgroundColor: a === amount ? G.accentSoft : 'rgba(0,0,0,0.25)',
                borderWidth: 1,
                borderColor: isThin ? G.caution : a === amount ? G.accent : G.border,
                opacity: noRoute ? 0.4 : lowBal ? 0.6 : 1,
              }}
            >
              <Text style={{ ...F.semibold, ...tabular, color: G.text, fontSize: 14 }}>{a} SOL</Text>
              <Text style={{ ...F.medium, color: isThin ? G.caution : G.faint, fontSize: 10 }}>
                {noRoute
                  ? 'no route'
                  : lowBal
                    ? 'low balance'
                    : isThin
                      ? 'high impact'
                      : impacts[a] !== undefined
                        ? 'safe size'
                        : ' '}
              </Text>
            </TouchableOpacity>
          )
        })}
      </View>

      {busy === 'quote' && (
        <Text style={{ ...F.regular, color: G.muted, fontSize: 13 }}>Getting best price and checking sell-back...</Text>
      )}
      {quote && out && (
        <View style={{ gap: 2 }}>
          <Text style={{ ...F.regular, ...tabular, color: G.textSoft, fontSize: 15, lineHeight: 21 }}>
            You get about{' '}
            <Text style={{ ...F.bold, color: G.text }}>
              {out} {ticker}
            </Text>
          </Text>
          <Text style={{ ...F.regular, ...tabular, color: G.muted, fontSize: 12, lineHeight: 18 }}>
            At least {minOut} after {quote.slippageBps / 100}% slippage
          </Text>
          {impact !== null && (
            <Text style={{ ...F.regular, ...tabular, color: thin ? G.caution : G.muted, fontSize: 12, lineHeight: 18 }}>
              Price impact {pct(impact)}% vs a 0.001 SOL quote{thin ? ' - pool is thin for this size' : ''}
            </Text>
          )}
          <Text
            style={{
              ...F.regular,
              ...tabular,
              color: sell === 'none' || (loss !== null && loss >= HIGH_LOSS_PCT) ? G.danger : G.muted,
              fontSize: 12,
              lineHeight: 18,
            }}
          >
            {sell === null
              ? 'Sell-back check...'
              : sell === 'none'
                ? 'Sell-back check: no route to sell this token back to SOL right now.'
                : `Sell-back check: selling right away returns about ${sellBack} SOL (round-trip loss ${pct(Math.max(0, loss ?? 0))}%)`}
          </Text>
          <Text style={{ ...F.regular, color: G.faint, fontSize: 11 }}>
            Route: {routeLabel(quote)} - quotes by Jupiter
          </Text>
        </View>
      )}

      {review && quote && (
        <View
          style={{
            backgroundColor: 'rgba(0,0,0,0.30)',
            borderRadius: 14,
            padding: 12,
            gap: 4,
            borderWidth: 1,
            borderColor: btnColor,
          }}
        >
          <Text style={{ ...F.bold, color: G.text, fontSize: 15 }}>Review before your wallet opens</Text>
          <Text style={{ ...F.regular, ...tabular, color: G.textSoft, fontSize: 13 }}>
            You pay: <Text style={{ ...F.semibold, color: G.text }}>{amount} SOL</Text> + network fee
          </Text>
          <Text style={{ ...F.regular, ...tabular, color: G.textSoft, fontSize: 13 }}>
            You get at least:{' '}
            <Text style={{ ...F.semibold, color: G.text }}>
              {minOut} {ticker}
            </Text>
          </Text>
          {impact !== null && (
            <Text style={{ ...F.regular, ...tabular, color: G.textSoft, fontSize: 13 }}>
              Price impact: <Text style={{ ...F.semibold, color: thin ? G.caution : G.text }}>{pct(impact)}%</Text>
            </Text>
          )}
          <Text style={{ ...F.regular, ...tabular, color: G.textSoft, fontSize: 13 }}>
            Sell-back now:{' '}
            <Text style={{ ...F.semibold, color: sell === 'none' ? G.danger : G.text }}>
              {sell === 'none' ? 'no route' : loss !== null ? `-${pct(Math.max(0, loss))}%` : 'checking...'}
            </Text>
          </Text>
          <Text style={{ ...F.regular, color: G.textSoft, fontSize: 13 }}>
            Scan verdict: <Text style={{ ...F.bold, color: btnColor }}>{band.toUpperCase()}</Text>
          </Text>
          {band === 'danger' && (
            <Text style={{ ...F.semibold, color: G.danger, fontSize: 13 }}>
              Last warning: you may not be able to sell this token.
            </Text>
          )}
          {cantPay && balText !== null && (
            <Text style={{ ...F.medium, ...tabular, color: G.caution, fontSize: 13 }}>
              Your balance: {balText} SOL. Not enough for this size + fees, so the wallet stays closed.
            </Text>
          )}
          <TouchableOpacity onPress={() => setReview(false)}>
            <Text style={{ ...F.semibold, color: G.accent, fontSize: 14, paddingTop: 6 }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      )}

      <TouchableOpacity
        disabled={blocked}
        onPress={buy}
        style={{
          backgroundColor: blocked ? G.disabled : btnColor,
          borderRadius: 14,
          padding: 15,
          alignItems: 'center',
        }}
      >
        <Text style={{ ...F.bold, color: blocked ? G.muted : btnText, fontSize: 15, letterSpacing: 0.2 }}>
          {btnLabel}
        </Text>
      </TouchableOpacity>

      {error && <Text style={{ ...F.medium, color: G.danger, fontSize: 13, lineHeight: 19 }}>{error}</Text>}
      {signature && (
        <TouchableOpacity onPress={() => Linking.openURL(`https://solscan.io/tx/${signature}`)}>
          <Text style={{ ...F.semibold, color: G.clear, fontSize: 13, textDecorationLine: 'underline' }}>
            Sent. View transaction {signature.slice(0, 6)}...{signature.slice(-6)} on Solscan
          </Text>
        </TouchableOpacity>
      )}
    </View>
  )
}

const box = glassCard
