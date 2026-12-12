// Scan screen UI - paste or scan a mint, get the plain-language verdict.
// Original layout: single verdict card with a traffic-light band, range chips and
// reason list. Deliberately NOT derived from any Builder Kit recipe layout.
// Look: lightweight glass (see shell/ui/glass.tsx). Type: Inter, see F in glass.tsx. Logic unchanged.

import { useState } from 'react'
import { Keyboard, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useStore } from '@nanostores/react'
import { scanError, scanLoading, scanResult, scanToken, isValidMint } from '../data-access/scan-client'
import { SwapPanel } from '@/features/swap/ui/swap-panel'
import { F, G, GlassScreen, glassCard, tabular } from '@/features/shell/ui/glass'

const BAND_LABEL: Record<string, string> = {
  clear: 'LOOKS CLEAR',
  caution: 'BE CAREFUL',
  danger: 'DANGEROUS',
  filtered: 'FILTERED',
}
const BAND_COLOR: Record<string, string> = {
  clear: G.clear,
  caution: G.caution,
  danger: G.danger,
  filtered: G.filtered,
}

export function ScanScreen() {
  const insets = useSafeAreaInsets()
  const [mint, setMint] = useState('')
  const [touched, setTouched] = useState(false)
  const result = useStore(scanResult)
  const loading = useStore(scanLoading)
  const error = useStore(scanError)

  const valid = isValidMint(mint)

  // The button drives the same atoms the UI reads (loading -> result/error).
  const runScan = () => {
    if (!valid) return
    Keyboard.dismiss() // free the screen for the verdict
    scanLoading.set(true)
    scanError.set(null)
    scanResult.set(null)
    scanToken(mint)
      .then((snap) => scanResult.set(snap))
      .catch((e) => scanError.set(e instanceof Error ? e.message : 'Scan failed.'))
      .finally(() => scanLoading.set(false))
  }

  const bandColor = result ? BAND_COLOR[result.verdict.band] : G.accent

  return (
    <GlassScreen>
      {/* "handled": the first tap on Scan token works while the keyboard is open. */}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingTop: insets.top + 20, gap: 16, minHeight: '100%' }}
      >
        <View style={{ gap: 8 }}>
          <Text style={{ ...F.bold, color: G.accent, fontSize: 12, letterSpacing: 1.6 }}>SCANFIRST</Text>
          <Text style={{ ...F.black, color: G.text, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 }}>
            No <Text style={{ color: G.accent }}>scan</Text>, no buy.
          </Text>
          <Text style={{ ...F.regular, color: G.muted, fontSize: 15, lineHeight: 22 }}>
            Paste a Solana token mint address. Get a{' '}
            <Text style={{ ...F.semibold, color: G.textSoft }}>plain risk verdict</Text> before you swap.
          </Text>
        </View>

        <View style={{ ...glassCard, gap: 12 }}>
          <TextInput
            placeholder="Token mint address"
            placeholderTextColor={G.faint}
            value={mint}
            onChangeText={(t) => {
              setMint(t)
              setTouched(true)
            }}
            autoCapitalize="none"
            autoCorrect={false}
            style={{
              ...F.medium,
              color: G.text,
              backgroundColor: 'rgba(0,0,0,0.25)',
              borderColor: touched && !valid && mint.length > 0 ? G.danger : G.border,
              borderWidth: 1,
              borderRadius: 14,
              padding: 14,
              fontSize: 15,
            }}
          />
          {touched && !valid && mint.length > 0 && (
            <Text style={{ ...F.medium, color: G.danger, fontSize: 13 }}>
              That does not look like a Solana mint address.
            </Text>
          )}

          <TouchableOpacity
            disabled={!valid || loading}
            onPress={runScan}
            activeOpacity={0.8}
            style={{
              backgroundColor: valid && !loading ? G.accent : G.disabled,
              borderRadius: 14,
              paddingVertical: 15,
              alignItems: 'center',
            }}
          >
            <Text
              style={{ ...F.bold, color: valid && !loading ? G.onAccent : G.muted, fontSize: 16, letterSpacing: 0.2 }}
            >
              {loading ? 'Scanning...' : 'Scan token'}
            </Text>
          </TouchableOpacity>
        </View>

        {error && <Text style={{ ...F.medium, color: G.danger, fontSize: 14, lineHeight: 20 }}>{error}</Text>}

        {result && (
          <View style={{ ...glassCard, borderLeftColor: bandColor, borderLeftWidth: 3 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Text style={{ ...F.bold, color: G.text, fontSize: 18, lineHeight: 24, flexShrink: 1 }}>
                {result.data.name || 'Unknown token'}
                {result.data.symbol ? (
                  <Text style={{ ...F.medium, color: G.muted }}>{` $${result.data.symbol}`}</Text>
                ) : null}
              </Text>
              <Text
                style={{
                  ...F.bold,
                  color: bandColor,
                  backgroundColor: 'rgba(0,0,0,0.30)',
                  borderColor: bandColor,
                  borderWidth: 1,
                  fontSize: 12,
                  letterSpacing: 0.8,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 999,
                  overflow: 'hidden',
                }}
              >
                {BAND_LABEL[result.verdict.band]}
              </Text>
            </View>

            {result.verdict.range && (
              <Text style={{ ...F.regular, ...tabular, color: G.muted, fontSize: 13, lineHeight: 19 }}>
                Risk score range{' '}
                <Text style={{ ...F.semibold, color: G.text }}>
                  {result.verdict.range[0]} - {result.verdict.range[1]}
                </Text>
                {result.verdict.confidence === 'medium' ? (
                  <Text style={{ fontStyle: 'italic' }}> (some inputs are beta data)</Text>
                ) : null}
              </Text>
            )}

            {result.data.liquidity && (
              <Text style={{ ...F.regular, ...tabular, color: G.muted, fontSize: 13, lineHeight: 19 }}>
                Top pool liquidity{' '}
                <Text style={{ ...F.semibold, color: G.text }}>
                  ~${Math.round(result.data.liquidity.usd).toLocaleString('en-US')}
                </Text>
              </Text>
            )}

            <View style={{ gap: 8, marginTop: 4 }}>
              {result.verdict.reasons.map((r, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
                  <Text style={{ ...F.bold, color: bandColor, fontSize: 14, lineHeight: 21 }}>{'•'}</Text>
                  <Text style={{ ...F.regular, color: G.textSoft, fontSize: 14, lineHeight: 21, flex: 1 }}>{r}</Text>
                </View>
              ))}
            </View>

            <Text style={{ ...F.regular, color: G.faint, fontSize: 11, lineHeight: 16, marginTop: 8 }}>
              <Text style={{ ...F.semibold }}>Data by CoinGecko API</Text> - fetched{' '}
              {result.meta.fetched_at.slice(11, 19)} UTC, contract {result.meta.contract_version}
            </Text>
          </View>
        )}

        {result && <SwapPanel mint={result.data.address} band={result.verdict.band} symbol={result.data.symbol} />}
      </ScrollView>
      {/* Solid strip under the status bar so scrolled text never runs into the clock and icons. */}
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: G.bg }}
      />
    </GlassScreen>
  )
}
