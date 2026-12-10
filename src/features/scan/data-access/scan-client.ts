// Scan Before You Buy - core scan feature for the Long Tail Seeker entry.
// Talks ONLY to the shared proxy (contract /v1). No CoinGecko key ever enters the app.

import { useEffect } from "react";
import { useStore } from '@nanostores/react';
import { atom } from 'nanostores';

// --- state ---

export type ScanVerdict = {
  band: 'clear' | 'caution' | 'danger' | 'filtered';
  range: number[] | null;
  reasons: string[];
  confidence: 'high' | 'medium';
};

export type ScanSnapshot = {
  data: {
    address: string;
    network: string;
    name: string | null;
    symbol: string | null;
    authorities: { mint_authority: boolean; freeze_authority: boolean };
    beta: { is_honeypot: string; gt_score: number | null };
    holders: { top10TotalPercent: number; top10NonLpPercent: number; beta: boolean } | null;
    liquidity: { usd: number; pool_id: string | null } | null;
    price_usd: number | null;
  };
  verdict: ScanVerdict;
  meta: { contract_version: string; fetched_at: string };
};

export const scanResult = atom<ScanSnapshot | null>(null);
export const scanError = atom<string | null>(null);
export const scanLoading = atom<boolean>(false);

// Default to 127.0.0.1 (works on a physical device via `adb reverse tcp:8787 tcp:8787`).
// Emulator builds use EXPO_PUBLIC_PROXY_BASE_URL=http://10.0.2.2:8787; release builds
// point it at your deployed proxy. The client token must match one of the proxy's
// CLIENT_TOKENS; it is a rate-limit handle, never the CoinGecko key.
const PROXY_BASE = process.env.EXPO_PUBLIC_PROXY_BASE_URL || 'http://127.0.0.1:8787';
const CLIENT_TOKEN = process.env.EXPO_PUBLIC_PROXY_CLIENT_TOKEN || '';

export const MINT_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidMint(input: string): boolean {
  return MINT_REGEX.test(input.trim());
}

export async function scanToken(address: string): Promise<ScanSnapshot> {
  const res = await fetch(`${PROXY_BASE}/v1/token/solana/${address.trim()}`, {
    headers: { 'X-Client-Token': CLIENT_TOKEN },
  });
  if (res.status === 404) throw new Error('Token not found on Solana.');
  if (res.status === 401) throw new Error('Proxy rejected this app build.');
  if (res.status === 429) throw new Error('Too many scans, wait a moment.');
  if (!res.ok) throw new Error('Scan failed, try again.');
  return (await res.json()) as ScanSnapshot;
}

export function useScan(address: string | null) {
  useEffect(() => {
    if (!address || !isValidMint(address)) return;
    scanLoading.set(true);
    scanError.set(null);
    scanResult.set(null);
    scanToken(address)
      .then((snap) => scanResult.set(snap))
      .catch((e) => scanError.set(e instanceof Error ? e.message : 'Scan failed.'))
      .finally(() => scanLoading.set(false));
  }, [address]);
}
