# Forex SMC Signal Scanner

Responsive static website for phone and desktop. It scans six major pairs with a mechanical top-down model: 4H structure/BOS, 1H fair value gap or order block, then a 15m liquidity sweep and CHoCH. It only displays analysis and does not place trades.

## Run locally

Serve this directory over HTTP (for example `python3 -m http.server 8000`) and open it in a browser. Enter a Twelve Data API key and tap **Scan six pairs**. No API key is stored in local storage or committed to the site. Browser requests send it directly to Twelve Data, where it is visible in developer tools. Use a separate, restricted key.

The static site makes 18 provider requests to scan all pairs and spaces requests by 8.5 seconds, so a scan takes a few minutes. GitHub Pages has no backend proxy; if Twelve Data blocks browser cross-origin requests, use a server-backed deployment instead.

## GitHub Pages

The included Actions workflow publishes this directory on pushes to `main`. Enable GitHub Pages with **Build and deployment: GitHub Actions** in the repository settings. The public website is not a secure place for a provider credential; this prototype asks the visitor to enter their own key and keeps it only in page memory.

## SMC rules

- 4H bias: most recent close-break of a confirmed swing level, otherwise HH/HL or LH/LL.
- 1H point of interest: most recent aligned, uninvalidated FVG or displacement order block.
- 15m entry: sweep/reclaim of a local swing followed by a close through the opposite swing, overlapping the 1H zone and occurring recently.
- Stop: beyond the sweep extreme with a small ATR buffer. Target: nearest opposing 4H swing liquidity, requiring at least 1.5R.

These are explicit approximations of discretionary SMC concepts and are not validated trading signals or financial advice. Provider candles may be incomplete; verify timestamps and paper-trade before relying on the analysis.
