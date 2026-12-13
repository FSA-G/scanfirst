# ScanFirst

**No scan, no buy.** ScanFirst is an Android app for Solana Mobile (Seeker) that scans a Solana token with
CoinGecko on-chain data before you buy it. You paste a mint address, get a plain-language risk verdict with the
evidence behind it, and only then can you buy with SOL. Your own wallet signs through Mobile Wallet Adapter (MWA);
ScanFirst never holds a key.

**Demo video (1:14):** [Watch on X](https://x.com/fsagonx/status/2131765416578166903)

## Download

- **APK (Android, arm64):** [Download from GitHub Releases (v1.0.0)](https://github.com/FSA-G/scanfirst/releases/download/v1.0.0/scanfirst-v1.0.0-r4-release-arm64-2026-12-12.apk)
- File: `scanfirst-v1.0.0-r4-release-arm64-2026-12-12.apk`
- SHA-256: `A8578099B5D06DB3DF56B87BE231F3FE90E21EC3DB6EB75ACEB843F933D63A02`

Install on a Seeker or any Android phone with a Solana wallet app (tested with Phantom). Allow "install unknown apps"
for your browser or file manager.

## Screenshots

|                   1. Scan verdict                    |            2. Review before the wallet opens            |              3. Wallet signs (Phantom)               |               4. Sent and confirmed                |
| :--------------------------------------------------: | :-----------------------------------------------------: | :--------------------------------------------------: | :------------------------------------------------: |
| ![Scan verdict](docs/screenshots/1-scan-verdict.png) | ![Review](docs/screenshots/2-review-before-signing.png) | ![Wallet signs](docs/screenshots/3-wallet-signs.png) | ![Sent](docs/screenshots/4-sent-and-confirmed.png) |

## What it does

1. **Scan.** Paste a Solana token mint. ScanFirst shows a verdict band (`clear`, `caution`, `danger`, or
   `filtered` for NSFW-flagged tokens), a risk score _range_ (never a single fake-precise number), and the reasons:
   mint and freeze authority, honeypot flag, top-10 holder concentration, top pool liquidity.
   Unknown data is never treated as safe: an unknown honeypot status, for example, keeps the verdict at caution or worse.
2. **Buy with SOL, guarded.** Under the verdict there is a small buy panel (0.01 / 0.05 / 0.1 SOL), not a trading
   screen:
   - **Price impact** is measured against a tiny 0.001 SOL reference quote. Sizes with 1% impact or more are marked
     thin; the default is the largest safe size.
   - **Sell-back check:** a token to SOL quote shows what you would get back if you sold right away (round-trip loss).
   - **Two taps:** tap 1 opens a review (you pay, you get at least, impact, sell-back, verdict); tap 2 opens the wallet.
     `danger` tokens carry a last red warning; `filtered` tokens get no buy button.
   - **Minimum received is re-checked** right before signing. If the quote got worse, ScanFirst stops and asks you
     to review again.
   - **Balance check:** reviewing is always free; the wallet only opens if you have the amount plus 0.003 SOL
     headroom for fees and a possible new token account.
3. **Send and confirm.** The wallet signs; ScanFirst sends the transaction itself, rebroadcasts it every 2 seconds
   and waits for confirmation, then links the transaction on Solscan.

Swap quotes and routes come from Jupiter (`lite-api.jup.ag/swap/v1`). Token data comes from CoinGecko through the
proxy in [`proxy/`](proxy/).

## How CoinGecko API is used

All token risk data in ScanFirst comes from the **CoinGecko API (on-chain / GeckoTerminal endpoints)**. The app
never calls CoinGecko directly and never sees the API key.

```
ScanFirst app --GET /v1/token/solana/{mint}--> proxy (Node 20) --x-cg-pro-api-key--> CoinGecko Pro API
   (X-Client-Token, no CoinGecko key)          key in server env only
```

For one scan the proxy calls:

| CoinGecko endpoint                                                     | Used for                                                                              |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /onchain/networks/solana/tokens/{address}/info`                   | name, symbol, decimals, mint / freeze authority, honeypot flag, NSFW flag, GT score   |
| `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=10` | top-10 holder concentration, excluding LP / locked holders (beta data, shown as such) |
| `GET /onchain/networks/solana/tokens/{address}/pools`                  | pool count and top pool reserve in USD (liquidity / exit risk)                        |
| `GET /onchain/networks/solana/tokens/{address}/top_traders?traders=10` | extra evidence only (high-frequency / bot traders); does not change the verdict       |

The verdict engine ([`proxy/src/contract-v1.js`](proxy/src/contract-v1.js)) turns these into a band, a score range and
plain-language reasons. Rules it enforces:

- The CoinGecko key lives **only in the proxy's server environment**. It is not in this repo, the APK or any client.
- Beta fields (holders, GT score) produce a range and a caveat, never a single score.
- `unknown` never improves a verdict; it caps the best band at `caution`. Missing holder or pool data counts as unknown.
- The top pool is the first one in CoinGecko's order. Pools that report $100M or more with under 10% of it traded in
  24 hours are skipped, because some pair a real token with a fake one. If that skips every pool, the proxy asks again
  sorted by 24-hour volume.
- USDC and USDT (exact mints) keep mint and freeze authority by design: both are listed but not scored, and the verdict
  is never `clear`.
- Every response is a timestamped snapshot (`meta.fetched_at`, contract `v1`), and every upstream call is written to
  a local receipts log (`proxy/receipts/`, git-ignored) for auditing.
- The proxy adds a per-client rate limit, a circuit breaker for upstream failures, a short snapshot cache and an
  upstream timeout.
- The app shows **"Data by CoinGecko API"** with the fetch time on every verdict and on the buy panel.

The proxy also has a `/v1/wallet/{network}/{address}` endpoint (CoinGecko wallet balances, PnL and trades). ScanFirst
does not call it; our web entry Token Autopsy does.

## How this differs from Token Autopsy

We also built [Token Autopsy](https://github.com/FSA-G/token-autopsy), a separate entry in the Analytics, Data & Media
track. It is a read-only web report: it shows the evidence behind a token's risk and looks into a public wallet, and it
never connects to a wallet. ScanFirst is a native Android app for the moment of buying: it scans, quotes, checks price
impact and the way back out, then signs on the phone with Mobile Wallet Adapter.

What they share: the small data proxy in `proxy/` and its scoring rules. Each repo carries its own copy, so each one
runs on its own.

## How Solana Mobile is used

- **Built on the official Solana Mobile Expo template** (Expo + React Native, `@solana/kit`,
  `@wallet-ui/react-native-kit`, HeroUI Native, Uniwind). Development started from that template on 8 Dec 2026; the
  scan, swap and UI work in this repo was built on top of it.
- **Mobile Wallet Adapter** (via `@wallet-ui/react-native-kit`) connects to the MWA wallet app on the phone (tested
  with Phantom). ScanFirst only asks the wallet to **sign** (`signTransactions`). It then sends the
  signed transaction to Solana mainnet itself, rebroadcasts it and waits for confirmation (`sendAndConfirmSwap` in
  [`src/features/swap/data-access/jupiter.ts`](src/features/swap/data-access/jupiter.ts)). A fresh blockhash is
  stamped right before signing, with a capped priority fee (max 0.0002 SOL).
- **Verified dApp identity.** The MWA identity is `ScanFirst` at an HTTPS domain. That domain serves
  `/.well-known/assetlinks.json` (from the proxy) with the release certificate fingerprint, so the wallet can verify
  the request really comes from this app.
- **Seeker features from the template** stay in the Wallet tab: `.skr` primary domain lookup and Seeker Genesis Token
  check.
- **Android keep-alive service** ([`MwaKeepAliveService.kt`](android/app/src/main/java/com/anonymous/seeker_app/MwaKeepAliveService.kt)):
  some Android power managers freeze a backgrounded app a few seconds after it leaves the screen, which kills the MWA
  handshake. A short foreground service runs only while the wallet is open and stops as soon as ScanFirst is back on
  screen. No network, no data.

**Proof on mainnet.** On 10 Dec 2026 the release APK bought `$pippin` for 0.01 SOL: Phantom signed, ScanFirst sent and
confirmed it. The transaction finished with no error and received **61.444184 $pippin** (the review promised at least
60.8297).

- Transaction: [`4mqcA8...A61oRn` on Solscan](https://solscan.io/tx/4mqcA8ZPUEhHygeTuDvyJj7TTwMAnFmzEfW1VMktXXuh6cyXkbLAtRxGPiKihEccdet5hBkZ4NCkYtDZr3A61oRn)
- Network fee 0.000013662 SOL; one-time token account rent 0.00148844 SOL (refundable if the account is closed).
- Receipt: [`docs/receipts/swap-pippin-0.01sol-2026-12-10.json`](docs/receipts/swap-pippin-0.01sol-2026-12-10.json)

## Setup and build

### Requirements

- Node.js 20 or newer, npm
- JDK 17 and the Android SDK (for building the APK)
- An Android phone (the release APK is arm64 only) with a Solana MWA wallet (for example Phantom)
- A CoinGecko API key with access to the on-chain endpoints (for the proxy only)

### 1. Run the proxy (holds the CoinGecko key)

```bash
cd proxy
cp .env.example .env
# edit .env: set COINGECKO_API_KEY and your own CLIENT_TOKENS
npm start            # listens on :8787, no npm install needed (zero dependencies)
npm run selftest     # optional: runs the verdict engine on live CoinGecko data with your key
```

### 2. Configure the app

```bash
cp .env.example .env
# EXPO_PUBLIC_PROXY_BASE_URL     -> where the proxy runs
# EXPO_PUBLIC_PROXY_CLIENT_TOKEN -> one of the proxy's CLIENT_TOKENS
npm install
```

On a physical phone with the proxy on your computer, run `adb reverse tcp:8787 tcp:8787` and keep
`EXPO_PUBLIC_PROXY_BASE_URL=http://127.0.0.1:8787`.

### 3. Run in development

```bash
npm run android      # builds and installs the dev client (expo run:android)
npm run dev          # starts Metro
```

This app uses native modules and `expo-dev-client`, so it does not run in Expo Go.

### 4. Build a release APK

The `android/` folder is committed on purpose (custom MWA keep-alive service, bundled Inter fonts, release signing
from environment variables). Do not run `expo prebuild --clean`, it would overwrite those files.

`EXPO_PUBLIC_*` values are inlined into the JS bundle at build time; export them in the same shell before building
(or keep them in `.env`).

```bash
export EXPO_PUBLIC_PROXY_BASE_URL=https://your-proxy.example.com
export EXPO_PUBLIC_PROXY_CLIENT_TOKEN=your-client-token
cd android
# optional release signing (otherwise the template debug key is used):
export SEEKER_STORE_FILE=/path/to/your-release-key.p12
export SEEKER_KEY_ALIAS=your-alias
export SEEKER_STORE_PASSWORD=...
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# output: android/app/build/outputs/apk/release/app-release.apk
```

If you fork this app, change the MWA identity domain in
[`src/features/core/data-access/app-providers.tsx`](src/features/core/data-access/app-providers.tsx) to a domain you
control, and set `APP_CERT_SHA256` on your proxy to the fingerprint of your own signing certificate.

## Project layout

```
src/app/                       Expo Router screens (Wallet, Scan, Tools, Settings)
src/features/scan/             scan client (calls the proxy) and the verdict screen
src/features/swap/             Jupiter quotes, guards, sign via MWA, send and confirm
src/features/wallet/, tools/   wallet connect, balance, activity, MWA demo actions (from the template)
android/                       native project (keep-alive service, fonts, signing config)
proxy/                         CoinGecko proxy and verdict engine (Node 20, no dependencies)
docs/                          screenshots and the mainnet swap receipt
```

## Security notes

- No API keys, `.env` files, signing keys or client tokens are committed. See `.env.example` and
  `proxy/.env.example`.
- `EXPO_PUBLIC_*` values are compiled into the APK and are not secrets. The client token is only a rate-limit
  handle for the proxy.
- ScanFirst is a risk-reading tool, not financial advice. A `clear` verdict means no red flags were found in the
  data available at that moment.

## License

Apache License 2.0 (inherited from the Solana Mobile template), see [LICENSE](LICENSE). The bundled Inter font is under the SIL Open Font License
([`Inter-OFL.txt`](android/app/src/main/assets/fonts/Inter-OFL.txt)).
