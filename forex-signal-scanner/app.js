"use strict";

const DEFAULT_PAIRS = ["EUR/USD", "GBP/USD", "USD/JPY", "USD/CHF", "AUD/USD", "USD/CAD"];
const REQUEST_SPACING_MS = 8500;
const REQUESTS_PER_PAIR = 4;
const INTERVAL_MS = { "4h": 4 * 60 * 60 * 1000, "1h": 60 * 60 * 1000, "15min": 15 * 60 * 1000 };
const statusElement = document.querySelector("#status");
const resultsElement = document.querySelector("#results");
const scanButton = document.querySelector("#scan-button");
const scanLabel = document.querySelector("#scan-label");
const progressBar = document.querySelector("#progress-bar");
const progressElement = document.querySelector("#progress");
const progressText = document.querySelector("#progress-text");
const apiKeyInput = document.querySelector("#api-key");
const rememberKeyInput = document.querySelector("#remember-key");
const forgetKeyButton = document.querySelector("#forget-key");
const keyDetails = document.querySelector("#key-details");
const keyState = document.querySelector("#key-state");
const summaryCaption = document.querySelector("#summary-caption");
const tilesElement = document.querySelector("#tiles");
const marketListElement = document.querySelector("#market-list");
const marketCountElement = document.querySelector("#market-count");
const marketMessageElement = document.querySelector("#market-message");
const marketInput = document.querySelector("#market-input");
const addMarketButton = document.querySelector("#add-market");
const filterButtons = Array.from(document.querySelectorAll(".tile"));
const tabButtons = Array.from(document.querySelectorAll("[data-tab]"));
const API_KEY_STORAGE_KEY = "forexSmcScanner.twelveDataApiKey";
const MARKET_LIST_STORAGE_KEY = "forexSmcScanner.marketPairs";

let lastRequestAt = 0;
let scanning = false;
let activeFilter = "ALL";
let marketListMessage = "";
let marketPairs = loadMarketPairs();
const candleCache = new Map();

try {
  const savedKey = localStorage.getItem(API_KEY_STORAGE_KEY);
  if (savedKey) {
    apiKeyInput.value = savedKey;
    keyDetails.open = false;
    keyState.textContent = "Saved on this browser";
    statusElement.textContent = "Saved key loaded for this browser. Tap Scan markets when ready.";
  } else {
    keyState.textContent = "Twelve Data API key required";
  }
} catch (error) {
  rememberKeyInput.checked = false;
  keyState.textContent = "Browser storage unavailable";
  statusElement.textContent = "Browser storage is unavailable; enter the key again next visit.";
}

document.querySelector("#toggle-key").addEventListener("click", (event) => {
  const show = apiKeyInput.type === "password";
  apiKeyInput.type = show ? "text" : "password";
  event.currentTarget.textContent = show ? "Hide" : "Show";
  event.currentTarget.setAttribute("aria-label", show ? "Hide API key" : "Show API key");
});

scanButton.addEventListener("click", scanMarkets);
forgetKeyButton.addEventListener("click", forgetSavedKey);
apiKeyInput.addEventListener("input", () => candleCache.clear());
addMarketButton.addEventListener("click", addMarketPair);
marketInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addMarketPair();
  }
});
marketListElement.addEventListener("click", (event) => {
  const removeButton = event.target.closest("[data-remove-pair]");
  if (!removeButton) return;
  marketPairs = marketPairs.filter((pair) => pair !== removeButton.dataset.removePair);
  saveMarketPairs();
  renderMarketList();
});
document.querySelector("#manage-key").addEventListener("click", () => {
  keyDetails.open = true;
  document.querySelector("#key-panel").scrollIntoView({ behavior: "smooth", block: "center" });
});
rememberKeyInput.addEventListener("change", () => {
  if (!rememberKeyInput.checked) stopRememberingKey();
});
document.querySelector("#theme").addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = nextTheme;
  try {
    localStorage.setItem("smc-theme", nextTheme);
  } catch (error) {
    statusElement.textContent = "Theme changed, but this browser could not save your preference.";
  }
});
tabButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const activeTab = button.dataset.tab;
    tabButtons.forEach((tab) => tab.setAttribute("aria-selected", String(tab === button)));
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.hidden = panel.id !== `tab-${activeTab}`;
    });
  });
});
filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeFilter = activeFilter === button.dataset.filter ? "ALL" : button.dataset.filter;
    filterButtons.forEach((tile) => tile.setAttribute("aria-pressed", String(tile.dataset.filter === activeFilter)));
    applyResultFilter();
  });
});
renderMarketList();

function normalizePair(value) {
  const compact = String(value).toUpperCase().replace(/\s/g, "");
  const match = compact.match(/^([A-Z]{3})\/?([A-Z]{3})$/);
  if (!match || match[1] === match[2]) return null;
  return `${match[1]}/${match[2]}`;
}

function loadMarketPairs() {
  try {
    const saved = localStorage.getItem(MARKET_LIST_STORAGE_KEY);
    if (saved === null) return [...DEFAULT_PAIRS];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Saved watchlist is invalid.");
    const normalized = parsed.map(normalizePair);
    if (normalized.some((pair) => !pair) || new Set(normalized).size !== normalized.length) {
      throw new Error("Saved watchlist contains invalid or duplicate currency pairs.");
    }
    return normalized;
  } catch (error) {
    marketListMessage = "Could not load the saved market list; using the default six pairs.";
    return [...DEFAULT_PAIRS];
  }
}

function saveMarketPairs() {
  try {
    localStorage.setItem(MARKET_LIST_STORAGE_KEY, JSON.stringify(marketPairs));
    marketListMessage = "";
    return true;
  } catch (error) {
    marketListMessage = "Market list changed for this session, but could not be saved in this browser.";
    return false;
  }
}

function addMarketPair() {
  const pair = normalizePair(marketInput.value);
  if (!pair) {
    marketMessageElement.textContent = "Enter a valid forex pair, such as EUR/JPY.";
    marketInput.focus();
    return;
  }
  if (marketPairs.includes(pair)) {
    marketMessageElement.textContent = `${pair} is already in your market list.`;
    marketInput.focus();
    return;
  }
  marketPairs.push(pair);
  marketInput.value = "";
  saveMarketPairs();
  renderMarketList(`${pair} added.`);
}

function renderMarketList(message = "") {
  marketListElement.replaceChildren();
  marketPairs.forEach((pair) => {
    const item = document.createElement("li");
    const symbol = document.createElement("strong");
    symbol.textContent = pair;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-market";
    remove.dataset.removePair = pair;
    remove.setAttribute("aria-label", `Remove ${pair} from market list`);
    remove.textContent = "Remove";
    remove.disabled = scanning;
    item.append(symbol, remove);
    marketListElement.append(item);
  });
  marketCountElement.textContent = `${marketPairs.length} ${marketPairs.length === 1 ? "pair" : "pairs"} · up to ${marketPairs.length * REQUESTS_PER_PAIR} requests per scan`;
  marketMessageElement.textContent = [message, marketListMessage].filter(Boolean).join(" ");
}

function setMarketControlsDisabled(disabled) {
  marketInput.disabled = disabled;
  addMarketButton.disabled = disabled;
  marketListElement.querySelectorAll("[data-remove-pair]").forEach((button) => {
    button.disabled = disabled;
  });
}

function applyResultFilter() {
  resultsElement.querySelectorAll(".card, .failure").forEach((card) => {
    card.hidden = activeFilter !== "ALL" && card.dataset.filter !== activeFilter;
  });
}

function forgetSavedKey() {
  try {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
    apiKeyInput.value = "";
    candleCache.clear();
    rememberKeyInput.checked = false;
    keyState.textContent = "No saved key";
    keyDetails.open = true;
    statusElement.textContent = "Saved key removed from this browser.";
  } catch (error) {
    statusElement.textContent = "Could not remove the saved key from browser storage.";
  }
}

function stopRememberingKey() {
  try {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
    keyState.textContent = "Key not saved";
    statusElement.textContent = "Saved key removed; the entered key remains available for this page.";
  } catch (error) {
    statusElement.textContent = "Could not remove the saved key from browser storage.";
  }
}

async function waitForRequestSlot() {
  const elapsed = Date.now() - lastRequestAt;
  if (lastRequestAt && elapsed < REQUEST_SPACING_MS) {
    await new Promise((resolve) => setTimeout(resolve, REQUEST_SPACING_MS - elapsed));
  }
  lastRequestAt = Date.now();
}

async function fetchCandles(pair, interval, outputsize, apiKey) {
  await waitForRequestSlot();
  const parameters = new URLSearchParams({
    symbol: pair,
    interval,
    outputsize: String(outputsize),
    apikey: apiKey,
    timezone: "UTC"
  });
  let response;
  try {
    response = await fetch(`https://api.twelvedata.com/time_series?${parameters.toString()}`, {
      headers: { Accept: "application/json" }
    });
  } catch (error) {
    throw new Error("Browser could not reach Twelve Data (network or cross-origin/CORS restriction).");
  }
  const body = await response.text();
  if (!response.ok) throw new Error(`Twelve Data HTTP ${response.status}: ${body.slice(0, 180)}`);

  let payload;
  try {
    payload = JSON.parse(body);
  } catch (error) {
    throw new Error("Twelve Data returned invalid JSON.");
  }
  if (payload.status === "error") {
    throw new Error(payload.message || "Twelve Data rejected the request.");
  }
  if (!Array.isArray(payload.values)) {
    const code = payload.code ? ` (provider code ${payload.code})` : "";
    throw new Error((payload.message || "Response has no candle values.") + code);
  }
  const intervalMs = INTERVAL_MS[interval];
  const candles = payload.values.map((value) => {
    const candle = {
      datetime: String(value.datetime),
      open: Number(value.open),
      high: Number(value.high),
      low: Number(value.low),
      close: Number(value.close)
    };
    if (Object.values(candle).some((item) => typeof item === "number" && !Number.isFinite(item))) {
      throw new Error("Provider returned invalid OHLC candle data.");
    }
    return candle;
  });
  const now = Date.now();
  const closed = [];
  let forming = null;
  candles.forEach((candle) => {
    const candleStart = parseProviderTime(candle.datetime);
    if (!Number.isFinite(candleStart)) return;
    if (candleStart + intervalMs <= now) closed.push(candle);
    else if (candleStart <= now && (!forming || candleStart > parseProviderTime(forming.datetime))) forming = candle;
  });
  return { closed, forming };
}

function candleCacheKey(pair, interval) {
  return `${pair}:${interval}`;
}

function findReusableCandles(pair, interval, minimumExpiry) {
  const cached = candleCache.get(candleCacheKey(pair, interval));
  return cached && cached.expiresAt > minimumExpiry ? cached : null;
}

async function fetchPairCandles(pair, interval, outputsize, apiKey, reusableCacheKeys, trackRequest) {
  const key = candleCacheKey(pair, interval);
  if (reusableCacheKeys.has(key)) return candleCache.get(key).series;

  const series = await trackRequest(fetchCandles(pair, interval, outputsize, apiKey));
  if (interval === "4h" || interval === "1h") {
    const latestClosedStart = Math.max(...series.closed.map((candle) => parseProviderTime(candle.datetime)));
    if (Number.isFinite(latestClosedStart)) {
      candleCache.set(key, {
        series,
        expiresAt: latestClosedStart + 2 * INTERVAL_MS[interval]
      });
    }
  }
  return series;
}

function parseProviderTime(value) {
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  const normalized = hasTimezone ? value : `${value.replace(" ", "T")}Z`;
  return Date.parse(normalized);
}

async function fetchLiveQuote(pair, apiKey) {
  await waitForRequestSlot();
  const parameters = new URLSearchParams({ symbol: pair, apikey: apiKey, timezone: "UTC" });
  let response;
  try {
    response = await fetch(`https://api.twelvedata.com/quote?${parameters.toString()}`, {
      headers: { Accept: "application/json" }
    });
  } catch (error) {
    throw new Error("Browser could not reach Twelve Data for the live quote (network or cross-origin/CORS restriction).");
  }
  const body = await response.text();
  if (!response.ok) throw new Error(`Twelve Data quote HTTP ${response.status}: ${body.slice(0, 180)}`);

  let payload;
  try {
    payload = JSON.parse(body);
  } catch (error) {
    throw new Error("Twelve Data returned invalid quote JSON.");
  }
  if (payload.status === "error") throw new Error(payload.message || "Twelve Data rejected the quote request.");

  const price = Number(payload.close);
  const timestamp = Number(payload.timestamp) * 1000;
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(timestamp) || timestamp <= 0) {
    throw new Error(payload.message || "Twelve Data returned a quote without a valid price and timestamp.");
  }
  const marketOpen = payload.is_market_open === true || payload.is_market_open === "true"
    ? true
    : payload.is_market_open === false || payload.is_market_open === "false"
      ? false
      : null;
  const ageMs = Date.now() - timestamp;
  const fresh = ageMs >= -2 * 60 * 1000 && ageMs <= 15 * 60 * 1000;
  return {
    price,
    timestamp,
    marketOpen,
    state: marketOpen === false ? "Market closed" : fresh ? "Live quote" : "Quote may be delayed"
  };
}

async function scanMarkets() {
  if (scanning) return;
  const scanPairs = [...marketPairs];
  if (!scanPairs.length) {
    marketMessageElement.textContent = "Add at least one pair before scanning.";
    marketInput.focus();
    return;
  }
  const requestTotal = scanPairs.length * REQUESTS_PER_PAIR;
  const estimatedFullScanMs = requestTotal * REQUEST_SPACING_MS;
  const cacheMinimumExpiry = Date.now() + estimatedFullScanMs;
  const reusableCacheKeys = new Set();
  scanPairs.forEach((pair) => {
    ["4h", "1h"].forEach((interval) => {
      if (findReusableCandles(pair, interval, cacheMinimumExpiry)) {
        reusableCacheKeys.add(candleCacheKey(pair, interval));
      }
    });
  });
  const requestsToMake = scanPairs.length * 2
    + scanPairs.reduce((total, pair) => total + ["4h", "1h"].filter(
      (interval) => !reusableCacheKeys.has(candleCacheKey(pair, interval))
    ).length, 0);

  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    statusElement.textContent = "Enter your Twelve Data API key first.";
    keyDetails.open = true;
    apiKeyInput.focus();
    return;
  }

  let storageNotice = "";
  if (rememberKeyInput.checked) {
    try {
      localStorage.setItem(API_KEY_STORAGE_KEY, apiKey);
      keyState.textContent = "Saved on this browser";
    } catch (error) {
      storageNotice = "Could not remember the key; this scan will continue without saving it.";
      rememberKeyInput.checked = false;
      keyState.textContent = "Key not saved";
    }
  } else {
    try {
      localStorage.removeItem(API_KEY_STORAGE_KEY);
      keyState.textContent = "Key not saved";
    } catch (error) {
      storageNotice = "Could not remove the old saved key; this scan will continue with the entered key.";
    }
  }

  scanning = true;
  scanButton.disabled = true;
  scanButton.classList.add("busy");
  scanLabel.textContent = "Scanning...";
  setMarketControlsDisabled(true);
  keyDetails.open = false;
  resultsElement.replaceChildren();
  tilesElement.hidden = true;
  summaryCaption.textContent = `Scanning ${scanPairs.length} ${scanPairs.length === 1 ? "pair" : "pairs"}`;
  activeFilter = "ALL";
  filterButtons.forEach((tile) => tile.setAttribute("aria-pressed", "false"));
  progressElement.hidden = false;
  progressBar.style.width = "0%";
  progressBar.parentElement.setAttribute("aria-valuemax", String(requestsToMake));
  progressBar.parentElement.setAttribute("aria-valuenow", "0");
  progressText.textContent = `0 / ${requestsToMake} provider requests`;
  const cachedPairCount = new Set(
    [...reusableCacheKeys].map((key) => key.split(":")[0])
  ).size;
  const startMessage = `Starting scan of ${scanPairs.length} ${scanPairs.length === 1 ? "pair" : "pairs"} (${requestsToMake} provider requests${cachedPairCount ? `, reusing 4H/1H data for ${cachedPairCount}` : ""}). Results appear as each pair finishes.`;
  statusElement.textContent = storageNotice ? `${storageNotice} ${startMessage}` : startMessage;
  marketMessageElement.textContent = `${scanPairs.length} ${scanPairs.length === 1 ? "pair" : "pairs"} queued.`;
  summaryCaption.textContent = `Scanning 0 of ${scanPairs.length}`;

  const results = [];
  const failures = [];
  let requestsCompleted = 0;
  async function trackRequest(request) {
    try {
      return await request;
    } finally {
      requestsCompleted += 1;
      updateProgress(requestsCompleted, requestsToMake);
    }
  }

  try {
    for (let i = 0; i < scanPairs.length; i += 1) {
      const pair = scanPairs[i];
      try {
        statusElement.textContent = `Scanning ${pair} (${i + 1}/${scanPairs.length}): fetching 4H structure...`;
        progressText.textContent = `${requestsCompleted} / ${requestsToMake} requests · ${pair} 4H`;
        const fourHour = await fetchPairCandles(pair, "4h", 180, apiKey, reusableCacheKeys, trackRequest);

        statusElement.textContent = `Scanning ${pair}: fetching 1H zones...`;
        progressText.textContent = `${requestsCompleted} / ${requestsToMake} requests · ${pair} 1H`;
        const oneHour = await fetchPairCandles(pair, "1h", 240, apiKey, reusableCacheKeys, trackRequest);

        statusElement.textContent = `Scanning ${pair}: fetching 15m entry data...`;
        progressText.textContent = `${requestsCompleted} / ${requestsToMake} requests · ${pair} 15m`;
        const fifteenMinute = await trackRequest(fetchCandles(pair, "15min", 240, apiKey));

        statusElement.textContent = `Scanning ${pair}: checking live quote...`;
        progressText.textContent = `${requestsCompleted} / ${requestsToMake} requests · ${pair} quote`;
        const analysis = SmcAnalyzer.analyze(pair, fourHour.closed, oneHour.closed, fifteenMinute.closed);
        analysis.chartCandles = [...fifteenMinute.closed, ...(fifteenMinute.forming ? [fifteenMinute.forming] : [])];
        analysis.formingCandle = fifteenMinute.forming;
        analysis.liveQuote = await trackRequest(fetchLiveQuote(pair, apiKey));
        if (analysis.direction !== "WAIT" && analysis.liveQuote.state !== "Live quote") {
          analysis.direction = "WAIT";
          analysis.explanation = `Setup conditions aligned on closed candles, but the latest quote is not fresh (${analysis.liveQuote.state.toLowerCase()}); no current entry confirmation.`;
        }
        results.push(analysis);
        renderResult(analysis);
      } catch (error) {
        if (error.name === "AbortError") throw error;
        const failure = `${pair}: ${error.message || "Scan failed."}`;
        failures.push(failure);
        renderFailure(failure);
      }
      updateSummary(results, failures);
      applyResultFilter();
      summaryCaption.textContent = `Scanned ${results.length + failures.length} of ${scanPairs.length}`;
    }

    const now = new Date();
    const scanTime = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    summaryCaption.textContent = `Updated ${scanTime}`;
    progressText.textContent = `${requestsCompleted} / ${requestsToMake} provider requests attempted`;
    updateSummary(results, failures);
    applyResultFilter();
    if (failures.length) {
      const completionMessage = `Scan finished with ${failures.length} pair(s) unavailable. Check your key, connection, and provider limits.`;
      statusElement.textContent = storageNotice ? `${storageNotice} ${completionMessage}` : completionMessage;
    } else {
      const completionMessage = "Scan complete. Check each timeframe and candle time before acting.";
      statusElement.textContent = storageNotice ? `${storageNotice} ${completionMessage}` : completionMessage;
    }
  } finally {
    scanning = false;
    scanButton.disabled = false;
    scanButton.classList.remove("busy");
    scanLabel.textContent = "Scan markets";
    setMarketControlsDisabled(false);
    renderMarketList();
  }
}

function updateProgress(requestsCompleted, requestTotal) {
  const percent = (requestsCompleted / requestTotal) * 100;
  progressBar.style.width = `${percent}%`;
  progressBar.parentElement.setAttribute("aria-valuenow", String(requestsCompleted));
  progressText.textContent = `${requestsCompleted} / ${requestTotal} provider requests`;
}

function classifyResult(result) {
  if (result.direction === "BUY" || result.direction === "SELL") return "ENTER";
  if (result.direction !== "WAIT") return "NO SETUP";
  return result.explanation.startsWith("Waiting") || result.explanation.includes("latest quote is not fresh")
    ? "WAIT"
    : "NO SETUP";
}

function updateSummary(results, failures) {
  const counts = { ENTER: 0, WAIT: 0, "NO SETUP": 0, ERROR: failures.length };
  results.forEach((result) => { counts[classifyResult(result)] += 1; });
  filterButtons.forEach((button) => {
    button.querySelector(".num").textContent = String(counts[button.dataset.filter]);
  });
  tilesElement.hidden = false;
}

function renderResult(result) {
  const card = document.createElement("article");
  const category = classifyResult(result);
  card.className = "card";
  card.dataset.status = category;
  card.dataset.filter = category;
  card.dataset.dir = result.direction;

  const head = document.createElement("div");
  head.className = "card-head";
  const pair = document.createElement("span");
  pair.className = "card-symbol";
  pair.textContent = result.symbol;
  const direction = document.createElement("span");
  direction.className = `direction ${result.direction.toLowerCase()}`;
  direction.textContent = result.direction === "WAIT" ? category : result.direction;
  head.append(pair, direction);

  const timestamp = document.createElement("p");
  timestamp.className = "meta";
  const quote = result.liveQuote;
  const quoteTime = new Date(quote.timestamp).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  timestamp.textContent = `Latest quote ${SmcAnalyzer.price(result.symbol, quote.price)} · ${quote.state} as of ${quoteTime} · Last closed 15m candle ${result.candleTime} UTC`;

  const lines = document.createElement("div");
  lines.className = "analysis-lines";
  addAnalysisLine(lines, "4H", result.fourHourContext);
  addAnalysisLine(lines, "1H", result.oneHourContext);
  addAnalysisLine(lines, "15M", result.fifteenMinuteContext);
  addAnalysisLine(lines, "READ", result.explanation);

  card.append(head, timestamp, lines);
  renderCandleChart(card, result);
  if (result.direction !== "WAIT") {
    const levels = document.createElement("p");
    levels.className = "level-line";
    levels.textContent = `Illustrative levels: entry ${SmcAnalyzer.price(result.symbol, result.entry)} · stop ${SmcAnalyzer.price(result.symbol, result.stop)} · target ${SmcAnalyzer.price(result.symbol, result.target)}`;
    card.append(levels);
  }
  resultsElement.append(card);
}

function renderCandleChart(card, result) {
  const candles = result.chartCandles
    .slice()
    .sort((a, b) => a.datetime.localeCompare(b.datetime))
    .slice(-48);
  if (!candles.length) return;

  const width = 640;
  const height = 250;
  const left = 12;
  const right = 550;
  const top = 14;
  const bottom = 216;
  const quotePrice = result.liveQuote.price;
  const prices = candles.flatMap((candle) => [candle.high, candle.low]).concat(quotePrice);
  const rawMin = Math.min(...prices);
  const rawMax = Math.max(...prices);
  const padding = Math.max((rawMax - rawMin) * 0.08, quotePrice * 0.00005);
  const min = rawMin - padding;
  const max = rawMax + padding;
  const y = (price) => top + ((max - price) / (max - min)) * (bottom - top);
  const step = (right - left) / candles.length;
  const bodyWidth = Math.max(2, Math.min(9, step * 0.58));
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("chart");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${result.symbol} 15-minute candlestick chart. Current quote ${SmcAnalyzer.price(result.symbol, quotePrice)}.`);

  for (let tick = 0; tick <= 4; tick += 1) {
    const price = max - ((max - min) * tick) / 4;
    const yPosition = y(price);
    appendSvg(svg, "line", { x1: left, x2: right, y1: yPosition, y2: yPosition, class: "chart-grid" });
    appendSvg(svg, "text", { x: right + 8, y: yPosition + 3, class: "chart-axis-label" },
      SmcAnalyzer.price(result.symbol, price));
  }

  candles.forEach((candle, index) => {
    const center = left + step * (index + 0.5);
    const up = candle.close >= candle.open;
    const className = up ? "chart-up" : "chart-down";
    appendSvg(svg, "line", {
      x1: center,
      x2: center,
      y1: y(candle.high),
      y2: y(candle.low),
      class: `chart-wick ${className}`
    });
    const bodyTop = Math.min(y(candle.open), y(candle.close));
    const bodyHeight = Math.max(1, Math.abs(y(candle.open) - y(candle.close)));
    appendSvg(svg, "rect", {
      x: center - bodyWidth / 2,
      y: bodyTop,
      width: bodyWidth,
      height: bodyHeight,
      class: `chart-body ${className}${candle === result.formingCandle ? " chart-forming" : ""}`
    });
  });

  const quoteY = y(quotePrice);
  appendSvg(svg, "line", { x1: left, x2: right, y1: quoteY, y2: quoteY, class: "chart-current-line" });
  appendSvg(svg, "circle", { cx: right, cy: quoteY, r: 3, class: "chart-current-dot" });
  appendSvg(svg, "text", { x: right + 8, y: quoteY - 5, class: "chart-current-label" },
    SmcAnalyzer.price(result.symbol, quotePrice));

  [0, Math.floor((candles.length - 1) / 2), candles.length - 1].forEach((index) => {
    const candle = candles[index];
    const center = left + step * (index + 0.5);
    appendSvg(svg, "text", { x: center, y: 238, class: "chart-axis-label chart-time-label", "text-anchor": "middle" },
      candle.datetime.slice(11, 16));
  });

  const wrap = document.createElement("figure");
  wrap.className = "chart-wrap";
  const caption = document.createElement("figcaption");
  caption.className = "chart-caption";
  const title = document.createElement("strong");
  title.textContent = `${result.symbol} · 15m candles`;
  const legend = document.createElement("span");
  legend.textContent = result.formingCandle
    ? "Quote snapshot · dashed candle is forming · scan to refresh"
    : "Gold line = quote snapshot · scan to refresh";
  caption.append(title, legend);
  wrap.append(caption, svg);
  card.append(wrap);
}

function appendSvg(svg, name, attributes, text = "") {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  if (text) element.textContent = text;
  svg.append(element);
}

function addAnalysisLine(parent, label, value) {
  const row = document.createElement("p");
  row.className = "analysis-line";
  const tag = document.createElement("strong");
  tag.textContent = label;
  const text = document.createElement("span");
  text.textContent = value;
  row.append(tag, text);
  parent.append(row);
}

function renderFailure(message) {
  const item = document.createElement("div");
  item.className = "failure";
  item.dataset.filter = "ERROR";
  item.textContent = message;
  resultsElement.append(item);
}
