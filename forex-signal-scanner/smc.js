(function (root) {
  "use strict";

  const SWING_WIDTH = 2;
  const MIN_REWARD_TO_RISK = 1.5;

  function sorted(candles) {
    return [...candles].sort((a, b) => a.datetime.localeCompare(b.datetime));
  }

  function swings(candles, highs) {
    const result = [];
    for (let i = SWING_WIDTH; i < candles.length - SWING_WIDTH; i += 1) {
      const value = highs ? candles[i].high : candles[i].low;
      let isExtreme = true;
      let isStrict = false;
      for (let offset = 1; offset <= SWING_WIDTH; offset += 1) {
        const before = highs ? candles[i - offset].high : candles[i - offset].low;
        const after = highs ? candles[i + offset].high : candles[i + offset].low;
        if (highs) {
          isExtreme = isExtreme && value >= before && value >= after;
          isStrict = isStrict || value > before || value > after;
        } else {
          isExtreme = isExtreme && value <= before && value <= after;
          isStrict = isStrict || value < before || value < after;
        }
      }
      if (isExtreme && isStrict) result.push({ index: i, price: value });
    }
    return result;
  }

  function lastSwingBefore(points, exclusiveIndex) {
    for (let i = points.length - 1; i >= 0; i -= 1) {
      if (points[i].index < exclusiveIndex) return points[i];
    }
    return null;
  }

  function fourHourStructure(candles) {
    const highs = swings(candles, true);
    const lows = swings(candles, false);
    let swingBias = "NEUTRAL";
    if (highs.length >= 2 && lows.length >= 2) {
      const previousHigh = highs[highs.length - 2].price;
      const latestHigh = highs[highs.length - 1].price;
      const previousLow = lows[lows.length - 2].price;
      const latestLow = lows[lows.length - 1].price;
      if (latestHigh > previousHigh && latestLow > previousLow) swingBias = "BULLISH";
      else if (latestHigh < previousHigh && latestLow < previousLow) swingBias = "BEARISH";
    }

    let latestBreak = null;
    const firstRecent = Math.max(SWING_WIDTH * 2 + 1, candles.length - 40);
    for (let i = firstRecent; i < candles.length; i += 1) {
      const high = lastSwingBefore(highs, i - SWING_WIDTH);
      const low = lastSwingBefore(lows, i - SWING_WIDTH);
      if (high && candles[i].close > high.price) {
        latestBreak = { bias: "BULLISH", level: high.price };
      } else if (low && candles[i].close < low.price) {
        latestBreak = { bias: "BEARISH", level: low.price };
      }
    }
    if (latestBreak) {
      return {
        bias: latestBreak.bias,
        description: `4H ${latestBreak.bias.toLowerCase()} BOS beyond ${latestBreak.level.toFixed(5)}.`
      };
    }
    if (swingBias !== "NEUTRAL") {
      return {
        bias: swingBias,
        description: swingBias === "BULLISH"
          ? "4H HH/HL structure is bullish."
          : "4H LH/LL structure is bearish."
      };
    }
    return { bias: "NEUTRAL", description: "4H swing structure is mixed." };
  }

  function averageBody(candles, endExclusive, period) {
    const start = Math.max(0, endExclusive - period);
    if (endExclusive <= start) return 0;
    let total = 0;
    for (let i = start; i < endExclusive; i += 1) {
      total += Math.abs(candles[i].close - candles[i].open);
    }
    return total / (endExclusive - start);
  }

  function zoneIsValid(candles, zone, bullish) {
    for (let i = zone.formedIndex + 1; i < candles.length; i += 1) {
      if (bullish ? candles[i].close < zone.low : candles[i].close > zone.high) return false;
    }
    return true;
  }

  function latestValidZone(candles, bias) {
    const bullish = bias === "BULLISH";
    const highs = swings(candles, true);
    const lows = swings(candles, false);
    let latest = null;
    const start = Math.max(2, candles.length - 100);

    function consider(candidate) {
      if (zoneIsValid(candles, candidate, bullish)
          && (!latest || candidate.formedIndex > latest.formedIndex)) {
        latest = candidate;
      }
    }

    for (let i = start; i < candles.length; i += 1) {
      const current = candles[i];
      const twoBack = candles[i - 2];
      const hasGap = bullish
        ? twoBack.high < current.low
        : current.high < twoBack.low;
      if (hasGap) {
        consider({
          low: bullish ? twoBack.high : current.high,
          high: bullish ? current.low : twoBack.low,
          formedIndex: i,
          datetime: current.datetime,
          kind: "fair value gap"
        });
      }

      const body = Math.abs(current.close - current.open);
      const displacement = averageBody(candles, i, 12);
      if (displacement <= 0
          || body < displacement * 1.5
          || (bullish ? current.close <= current.open : current.close >= current.open)) {
        continue;
      }
      const brokenSwing = lastSwingBefore(bullish ? highs : lows, i - SWING_WIDTH);
      const closesBeyondSwing = brokenSwing
        && (bullish ? current.close > brokenSwing.price : current.close < brokenSwing.price);
      if (!closesBeyondSwing) continue;

      let opposingIndex = -1;
      for (let j = i - 1; j >= Math.max(0, i - 5); j -= 1) {
        const prior = candles[j];
        if (bullish ? prior.close < prior.open : prior.close > prior.open) {
          opposingIndex = j;
          break;
        }
      }
      if (opposingIndex < 0) continue;
      const opposing = candles[opposingIndex];
      consider({
        low: opposing.low,
        high: opposing.high,
        formedIndex: i,
        datetime: current.datetime,
        kind: "order block"
      });
    }
    return latest;
  }

  function latestSweepAndShift(candles, zone, bias) {
    const bullish = bias === "BULLISH";
    const highs = swings(candles, true);
    const lows = swings(candles, false);
    const start = Math.max(SWING_WIDTH * 2 + 1, candles.length - 16);
    let latest = null;
    for (let i = start; i < candles.length - 1; i += 1) {
      const sweep = candles[i];
      if (sweep.datetime < zone.datetime || sweep.high < zone.low || sweep.low > zone.high) continue;
      const sweptLevel = lastSwingBefore(bullish ? lows : highs, i - SWING_WIDTH);
      const shiftLevel = lastSwingBefore(bullish ? highs : lows, i - SWING_WIDTH);
      if (!sweptLevel || !shiftLevel) continue;
      const swept = bullish
        ? sweep.low < sweptLevel.price && sweep.close > sweptLevel.price
        : sweep.high > sweptLevel.price && sweep.close < sweptLevel.price;
      if (!swept) continue;

      for (let confirmation = i + 1; confirmation < candles.length; confirmation += 1) {
        const close = candles[confirmation].close;
        const shifted = bullish ? close > shiftLevel.price : close < shiftLevel.price;
        if (shifted && confirmation >= candles.length - 4) {
          latest = {
            confirmationIndex: confirmation,
            extreme: bullish ? sweep.low : sweep.high
          };
          break;
        }
      }
    }
    return latest;
  }

  function atr(candles, period) {
    let total = 0;
    const first = Math.max(1, candles.length - period);
    const count = candles.length - first;
    for (let i = first; i < candles.length; i += 1) {
      const candle = candles[i];
      const previousClose = candles[i - 1].close;
      total += Math.max(
        candle.high - candle.low,
        Math.abs(candle.high - previousClose),
        Math.abs(candle.low - previousClose)
      );
    }
    return count ? total / count : 0;
  }

  function nearestLiquidityTarget(candles, bullish, entry) {
    const points = swings(candles, bullish);
    let nearest = NaN;
    for (const point of points) {
      const beyond = bullish ? point.price > entry : point.price < entry;
      if (beyond && (Number.isNaN(nearest)
          || (bullish ? point.price < nearest : point.price > nearest))) {
        nearest = point.price;
      }
    }
    return nearest;
  }

  function price(symbol, value) {
    const decimals = symbol.endsWith("/JPY") ? 3 : 5;
    return Number(value).toFixed(decimals);
  }

  function waitResult(symbol, candles, structure, zoneText, triggerText, explanation) {
    return {
      symbol,
      candleTime: candles[candles.length - 1].datetime,
      direction: "WAIT",
      entry: candles[candles.length - 1].close,
      stop: NaN,
      target: NaN,
      fourHourContext: structure.description,
      oneHourContext: zoneText,
      fifteenMinuteContext: triggerText,
      explanation
    };
  }

  function analyze(symbol, fourHourInput, oneHourInput, fifteenMinuteInput) {
    const fourHour = sorted(fourHourInput);
    const oneHour = sorted(oneHourInput);
    const fifteenMinute = sorted(fifteenMinuteInput);
    if (fourHour.length < 30 || oneHour.length < 30 || fifteenMinute.length < 30) {
      throw new Error("Insufficient candles for 4H, 1H, and 15m analysis.");
    }

    const structure = fourHourStructure(fourHour);
    const zone = structure.bias === "NEUTRAL" ? null : latestValidZone(oneHour, structure.bias);
    const zoneText = zone
      ? `1H ${zone.kind} zone ${price(symbol, zone.low)}-${price(symbol, zone.high)}, formed ${zone.datetime}.`
      : "No valid 1H order block or fair value gap aligned with 4H bias.";
    const trigger = zone ? latestSweepAndShift(fifteenMinute, zone, structure.bias) : null;
    const triggerText = trigger
      ? `15m liquidity sweep and CHoCH confirmed at ${fifteenMinute[trigger.confirmationIndex].datetime}.`
      : "No 15m liquidity sweep and structure shift inside the 1H zone.";
    const last = fifteenMinute[fifteenMinute.length - 1];
    if (structure.bias === "NEUTRAL") {
      return waitResult(symbol, fifteenMinute, structure, zoneText, triggerText,
        "4H structure is mixed; waiting for a clear directional bias.");
    }
    if (!zone) {
      return waitResult(symbol, fifteenMinute, structure, zoneText, triggerText,
        "No aligned, uninvalidated 1H point of interest was found.");
    }
    if (!trigger) {
      return waitResult(symbol, fifteenMinute, structure, zoneText, triggerText,
        "Waiting for a 15m sweep-and-shift entry trigger.");
    }

    const bullish = structure.bias === "BULLISH";
    const stop = trigger.extreme + (bullish ? -1 : 1) * atr(fifteenMinute, 14) * 0.1;
    const target = nearestLiquidityTarget(fourHour, bullish, last.close);
    if (Number.isNaN(target)) {
      return waitResult(symbol, fifteenMinute, structure, zoneText, triggerText,
        "No opposing 4H swing-liquidity target is available beyond the entry.");
    }
    const risk = Math.abs(last.close - stop);
    const reward = Math.abs(target - last.close);
    if (risk <= 0 || reward / risk < MIN_REWARD_TO_RISK) {
      return waitResult(symbol, fifteenMinute, structure, zoneText, triggerText,
        "The next 4H liquidity target is less than 1.5R away; setup filtered out.");
    }
    return {
      symbol,
      candleTime: last.datetime,
      direction: bullish ? "BUY" : "SELL",
      entry: last.close,
      stop,
      target,
      fourHourContext: structure.description,
      oneHourContext: zoneText,
      fifteenMinuteContext: triggerText,
      explanation: "Top-down SMC conditions aligned; entry is the latest 15m close."
    };
  }

  const api = { analyze, price };
  root.SmcAnalyzer = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
}(typeof globalThis !== "undefined" ? globalThis : window));
