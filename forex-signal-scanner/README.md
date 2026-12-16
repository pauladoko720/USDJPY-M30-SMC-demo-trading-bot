# Forex SMC Signal Scanner

Responsive static website for phone and desktop. It scans six major pairs with a mechanical top-down model: 4H structure/BOS, 1H fair value gap or order block, then a 15m liquidity sweep and CHoCH. It only displays analysis and does not place trades.

## Run locally

Open the site, enter a Twelve Data API key once, and leave **Remember key on this device** checked. The scanner saves it in this browser's local storage so later visits can start with one tap on **Scan markets**. Tap **Forget saved key** to remove it, or uncheck the box to stop saving it. The scanner uses a responsive dark/gold layout with a light/dark theme switch; theme preference is saved locally. The API key is not committed to the site, but local storage is readable by browser scripts and browser requests expose it to developer tools and Twelve Data. Do not save it on a shared device; use a separate, restricted key.

The static site makes 18 provider requests to scan all pairs and spaces requests by 8.5 seconds, so a scan takes a few minutes. GitHub Pages has no backend proxy; if Twelve Data blocks browser cross-origin requests, use a server-backed deployment instead.

## Published site

This directory is published from the `main` branch at [the scanner website](https://pauladoko720.github.io/USDJPY-M30-SMC-demo-trading-bot/forex-signal-scanner/). The public website is not a secure place for a provider credential; the key is stored locally only when the user leaves the remember option checked.

## SMC rules

- 4H bias: most recent close-break of a confirmed swing level, otherwise HH/HL or LH/LL.
- 1H point of interest: most recent aligned, uninvalidated FVG or displacement order block.
- 15m entry: sweep/reclaim of a local swing followed by a close through the opposite swing, overlapping the 1H zone and occurring recently.
- Stop: beyond the sweep extreme with a small ATR buffer. Target: nearest opposing 4H swing liquidity, requiring at least 1.5R.

These are explicit approximations of discretionary SMC concepts and are not validated trading signals or financial advice. Provider candles may be incomplete; verify timestamps and paper-trade before relying on the analysis.
