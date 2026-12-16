"use strict";

const PAIRS = ["EUR/USD", "GBP/USD", "USD/JPY", "USD/CHF", "AUD/USD", "USD/CAD"];
const REQUEST_SPACING_MS = 8500;
const statusElement = document.querySelector("#status");
const resultsElement = document.querySelector("#results");
const scanButton = document.querySelector("#scan-button");
const progressBar = document.querySelector("#progress-bar");
const apiKeyInput = document.querySelector("#api-key");
const scanTimeElement = document.querySelector("#scan-time");
const rememberKeyInput = document.querySelector("#remember-key");
const forgetKeyButton = document.querySelector("#forget-key");
const API_KEY_STORAGE_KEY = "forexSmcScanner.twelveDataApiKey";

let lastRequestAt = 0;
let scanning = false;

try {
  const savedKey = localStorage.getItem(API_KEY_STORAGE_KEY);
  if (savedKey) {
    apiKeyInput.value = savedKey;
    statusElement.textContent = "Saved key loaded for this browser. Tap Scan six pairs when ready.";
  }
} catch (error) {
  rememberKeyInput.checked = false;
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
rememberKeyInput.addEventListener("change", () => {
  if (!rememberKeyInput.checked) stopRememberingKey();
});

function forgetSavedKey() {
  try {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
    apiKeyInput.value = "";
    rememberKeyInput.checked = false;
    statusElement.textContent = "Saved key removed from this browser.";
  } catch (error) {
    statusElement.textContent = "Could not remove the saved key from browser storage.";
  }
}

function stopRememberingKey() {
  try {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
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
    apiKeyInput.focus();
    return;
  }

  let storageNotice = "";
  if (rememberKeyInput.checked) {
    try {
      localStorage.setItem(API_KEY_STORAGE_KEY, apiKey);
    } catch (error) {
      storageNotice = "Could not remember the key; this scan will continue without saving it.";
      rememberKeyInput.checked = false;
    }
  } else {
    try {
      localStorage.removeItem(API_KEY_STORAGE_KEY);
    } catch (error) {
      storageNotice = "Could not remove the old saved key; this scan will continue with the entered key.";
    }
  }

  scanning = true;
  scanButton.disabled = true;
  scanButton.textContent = "Scanning...";
  resultsElement.replaceChildren();
  progressBar.style.width = "0%";
  scanTimeElement.textContent = "";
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
        const fourHour = await fetchCandles(pair, "4h", 180, apiKey);
        requestsCompleted += 1;
        progressBar.style.width = `${(requestsCompleted / 18) * 100}%`;

        statusElement.textContent = `Scanning ${pair}: fetching 1H zones...`;
        const oneHour = await fetchCandles(pair, "1h", 240, apiKey);
        requestsCompleted += 1;
        progressBar.style.width = `${(requestsCompleted / 18) * 100}%`;

        statusElement.textContent = `Scanning ${pair}: fetching 15m entry data...`;
        const fifteenMinute = await fetchCandles(pair, "15min", 240, apiKey);
        requestsCompleted += 1;
        progressBar.style.width = `${(requestsCompleted / 18) * 100}%`;

        results.push(SmcAnalyzer.analyze(pair, fourHour, oneHour, fifteenMinute));
      } catch (error) {
        if (error.name === "AbortError") throw error;
        failures.push(`${pair}: ${error.message || "Scan failed."}`);
      }
    }

    results.forEach(renderResult);
    failures.forEach(renderFailure);
    const now = new Date();
    scanTimeElement.textContent = `Scanned ${now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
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
    scanButton.textContent = "Scan six pairs";
  }
}

function renderResult(result) {
  const card = document.createElement("article");
  card.className = "signal-card";

  const head = document.createElement("div");
  head.className = "signal-head";
  const pair = document.createElement("span");
  pair.className = "pair-name";
  pair.textContent = result.symbol;
  const direction = document.createElement("span");
  direction.className = `direction ${result.direction.toLowerCase()}`;
  direction.textContent = result.direction;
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
  item.textContent = message;
  resultsElement.append(item);
}
