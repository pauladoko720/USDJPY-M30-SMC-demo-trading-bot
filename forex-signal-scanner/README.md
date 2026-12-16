# Forex SMC Signal Scanner

Responsive static website for phone and desktop. It scans a customizable forex watchlist with a mechanical top-down model: 4H structure/BOS, 1H fair value gap or order block, then a 15m liquidity sweep and CHoCH. It only displays analysis and does not place trades.

## Run locally

Open the site, enter a Twelve Data API key once, and leave **Remember key on this device** checked. The scanner saves it in this browser's local storage so later visits can start with one tap on **Scan markets**. Tap **Forget saved key** to remove it, or uncheck the box to stop saving it. The scanner uses a responsive dark/gold layout with a light/dark theme switch; theme preference is saved locally. The API key is not committed to the site, but local storage is readable by browser scripts and browser requests expose it to developer tools and Twelve Data. Do not save it on a shared device; use a separate, restricted key.

Manage pairs in **Markets to scan**: add a pair in `AAA/BBB` format or remove pairs you do not want. The list is saved in this browser. The scanner shows results as each pair finishes and reuses still-valid 4H/1H candle data on repeat scans in the same open page. An uncached pair uses up to four Twelve Data requests, spaced by 8.5 seconds. Each result includes a 15m candlestick chart, a quote snapshot marker, and the forming candle when the provider supplies one. Tap **Scan markets** again to refresh the chart; it is not a streaming tick feed. The SMC analysis itself uses only closed candles. The scanner shows the quote timestamp and provider market-open state. Scan time and provider quotas grow with the number of pairs; “live” quote availability and delays depend on the Twelve Data plan. The API key is sent directly from the browser to Twelve Data. GitHub Pages has no backend proxy; if Twelve Data blocks browser cross-origin requests, a separately deployed server-side proxy is required.

## Published site

This directory is published from the `main` branch at [the scanner website](https://pauladoko720.github.io/USDJPY-M30-SMC-demo-trading-bot/forex-signal-scanner/). The public website is not a secure place for a provider credential; the key is stored locally only when the user leaves the remember option checked.

## SMC rules

- 4H bias: most recent close-break of a confirmed swing level, otherwise HH/HL or LH/LL.
- 1H point of interest: most recent aligned, uninvalidated FVG or displacement order block.
- 15m entry: sweep/reclaim of a local swing followed by a close through the opposite swing, overlapping the 1H zone and occurring recently.
- Stop: beyond the sweep extreme with a small ATR buffer. Target: nearest opposing 4H swing liquidity, requiring at least 1.5R.

These are explicit approximations of discretionary SMC concepts and are not validated trading signals or financial advice. A signal is based on the latest completed 15m candle, not an instruction to trade at the current quote. Verify quote and candle timestamps and paper-trade before relying on the analysis.
