"use strict";

const PAIRS = ["EUR/USD", "GBP/USD", "USD/JPY", "USD/CHF", "AUD/USD", "USD/CAD"];
const REQUEST_SPACING_MS = 8500;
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
const filterButtons = Array.from(document.querySelectorAll(".tile"));
const tabButtons = Array.from(document.querySelectorAll("[data-tab]"));
const API_KEY_STORAGE_KEY = "forexSmcScanner.twelveDataApiKey";

let lastRequestAt = 0;
let scanning = false;
let activeFilter = "ALL";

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

function applyResultFilter() {
  resultsElement.querySelectorAll(".card, .failure").forEach((card) => {
    card.hidden = activeFilter !== "ALL" && card.dataset.filter !== activeFilter;
  });
}

function forgetSavedKey() {
  try {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
    apiKeyInput.value = "";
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
    apikey: apiKey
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
  return payload.values.map((value) => {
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
}

async function scanMarkets() {
  if (scanning) return;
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
  keyDetails.open = false;
  resultsElement.replaceChildren();
  tilesElement.hidden = true;
  summaryCaption.textContent = "Scanning six pairs";
  activeFilter = "ALL";
  filterButtons.forEach((tile) => tile.setAttribute("aria-pressed", "false"));
  progressElement.hidden = false;
  progressBar.style.width = "0%";
  progressBar.parentElement.setAttribute("aria-valuenow", "0");
  progressText.textContent = "0 / 18 provider requests";
  const startMessage = "Starting top-down scan. Six pairs require 18 spaced API requests; this can take a few minutes.";
  statusElement.textContent = storageNotice ? `${storageNotice} ${startMessage}` : startMessage;

  const results = [];
  const failures = [];
  let requestsCompleted = 0;
  try {
    for (let i = 0; i < PAIRS.length; i += 1) {
      const pair = PAIRS[i];
      try {
        statusElement.textContent = `Scanning ${pair} (${i + 1}/${PAIRS.length}): fetching 4H structure...`;
        progressText.textContent = `${requestsCompleted} / 18 requests · ${pair} 4H`;
        const fourHour = await fetchCandles(pair, "4h", 180, apiKey);
        requestsCompleted += 1;
        updateProgress(requestsCompleted);

        statusElement.textContent = `Scanning ${pair}: fetching 1H zones...`;
        progressText.textContent = `${requestsCompleted} / 18 requests · ${pair} 1H`;
        const oneHour = await fetchCandles(pair, "1h", 240, apiKey);
        requestsCompleted += 1;
        updateProgress(requestsCompleted);

        statusElement.textContent = `Scanning ${pair}: fetching 15m entry data...`;
        progressText.textContent = `${requestsCompleted} / 18 requests · ${pair} 15m`;
        const fifteenMinute = await fetchCandles(pair, "15min", 240, apiKey);
        requestsCompleted += 1;
        updateProgress(requestsCompleted);

        results.push(SmcAnalyzer.analyze(pair, fourHour, oneHour, fifteenMinute));
      } catch (error) {
        if (error.name === "AbortError") throw error;
        failures.push(`${pair}: ${error.message || "Scan failed."}`);
      }
    }

    results.forEach(renderResult);
    failures.forEach(renderFailure);
    const now = new Date();
    const scanTime = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    summaryCaption.textContent = `Updated ${scanTime}`;
    progressText.textContent = `${requestsCompleted} / 18 requests completed`;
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
  }
}

function updateProgress(requestsCompleted) {
  const percent = (requestsCompleted / 18) * 100;
  progressBar.style.width = `${percent}%`;
  progressBar.parentElement.setAttribute("aria-valuenow", String(requestsCompleted));
  progressText.textContent = `${requestsCompleted} / 18 provider requests`;
}

function classifyResult(result) {
  if (result.direction === "BUY" || result.direction === "SELL") return "ENTER";
  return result.explanation.startsWith("Waiting") ? "WAIT" : "NO SETUP";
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
  timestamp.textContent = `Latest 15m close ${SmcAnalyzer.price(result.symbol, result.entry)} · ${result.candleTime} (provider time)`;

  const lines = document.createElement("div");
  lines.className = "analysis-lines";
  addAnalysisLine(lines, "4H", result.fourHourContext);
  addAnalysisLine(lines, "1H", result.oneHourContext);
  addAnalysisLine(lines, "15M", result.fifteenMinuteContext);
  addAnalysisLine(lines, "READ", result.explanation);

  card.append(head, timestamp, lines);
  if (result.direction !== "WAIT") {
    const levels = document.createElement("p");
    levels.className = "level-line";
    levels.textContent = `Illustrative levels: entry ${SmcAnalyzer.price(result.symbol, result.entry)} · stop ${SmcAnalyzer.price(result.symbol, result.stop)} · target ${SmcAnalyzer.price(result.symbol, result.target)}`;
    card.append(levels);
  }
  resultsElement.append(card);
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
