// Lightweight "glass" look: translucent cards + hairline borders over a dark backdrop
// with two soft color glows. No BlurView, no images, no extra packages, so it costs
// almost nothing at runtime. Accent is a lime green close to (not a copy of) CoinGecko's.

import type { PropsWithChildren } from 'react'
import { StyleSheet, View, type ViewStyle } from 'react-native'

export const G = {
  bg: '#07100C',
  glass: 'rgba(255,255,255,0.055)',
  glassStrong: 'rgba(255,255,255,0.085)',
  border: 'rgba(255,255,255,0.11)',
  borderTop: 'rgba(255,255,255,0.20)',
  accent: '#8BC34A',
  accentSoft: 'rgba(139,195,74,0.16)',
  onAccent: '#07100C',
  text: '#ECF3EE',
  textSoft: '#C9D6CD',
  muted: '#93A399',
  faint: '#7D8D83',
  clear: '#4ADE80',
  caution: '#FBBF24',
  danger: '#F87171',
  filtered: '#9CA3AF',
  disabled: 'rgba(255,255,255,0.08)',
} as const

// Inter (SIL OFL), bundled as static files in android/app/src/main/assets/fonts.
// On Android a custom family must be picked per weight, so use these instead of fontWeight.
// Hierarchy: black = headlines/CTAs, bold = titles, semibold = labels/chips,
// medium = key values, regular = body text.
export const F = {
  regular: { fontFamily: 'Inter-Regular' },
  medium: { fontFamily: 'Inter-Medium' },
  semibold: { fontFamily: 'Inter-SemiBold' },
  bold: { fontFamily: 'Inter-Bold' },
  black: { fontFamily: 'Inter-ExtraBold' },
} as const

// Numbers line up in columns (prices, amounts, percentages).
export const tabular = { fontVariant: ['tabular-nums' as const] }

export const glassCard: ViewStyle = {
  backgroundColor: G.glass,
  borderColor: G.border,
  borderTopColor: G.borderTop,
  borderWidth: StyleSheet.hairlineWidth * 2,
  borderRadius: 20,
  padding: 16,
  gap: 10,
}

// Two static, low-opacity circles behind the content. Rendered once per screen.
export function GlassBackdrop() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={{
          position: 'absolute',
          // Kept fully below the top edge so a screen header never cuts it into a hard line.
          top: 40,
          right: -150,
          width: 300,
          height: 300,
          borderRadius: 150,
          backgroundColor: 'rgba(139,195,74,0.10)',
        }}
      />
      <View
        style={{
          position: 'absolute',
          bottom: 40,
          left: -170,
          width: 320,
          height: 320,
          borderRadius: 160,
          backgroundColor: 'rgba(45,212,191,0.06)',
        }}
      />
    </View>
  )
}

export function GlassScreen({ children }: PropsWithChildren) {
  return (
    <View style={{ flex: 1, backgroundColor: G.bg }}>
      <GlassBackdrop />
      {children}
    </View>
  )
}
