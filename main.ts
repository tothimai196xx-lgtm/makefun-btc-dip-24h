// Dip-buy mean-reversion bot for btc-race-24h-20261201-1800.
//
// Idea: cbBTC on 1-minute bars spends long stretches grinding and only
// rarely pulls back hard. Chasing every wiggle pays ~26 bps a round trip
// in fees, slippage and pool impact, so this bot trades rarely and only
// when the pullback is big enough to be worth catching.
//
//   Entry: the close falls at least 1.5% below the highest close of the
//     last 240 bars (4 hours). One full-size buy, cash in, no scaling in.
//   Exit:  sell when the close is 0.9% above the buy's fill price, or
//     1.2% below it (hard stop), or after 360 bars held, whichever first.
//     A 30-bar cooldown follows every sell so one whipsaw cannot churn.
//   Fallback: if no trade has happened by bar 720 (half the window), a
//     shallower 0.5% dip below the 60-bar high is enough to buy. A bot
//     that never trades fails the race guardrail outright, so one late
//     high-conviction trade beats sitting out; the same exits apply.
//   No new buys in the last 90 bars: a fill there would be flattened
//     almost immediately at the last close.
//
// Everything is integer math on the bar closes (price_scale 5), so two
// runs on the same bars produce the same orders byte for byte. No clock,
// no randomness, no network, no files outside the repository.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Strategy constants, in basis points unless noted.
const TRAIL_BARS = 240; // 4-hour trailing high for the main dip
const DIP_BPS = 150n; // buy 1.5% below the trailing high
const TARGET_BPS = 90n; // sell 0.9% above the fill price
const STOP_BPS = 120n; // sell 1.2% below the fill price
const MAX_HOLD_BARS = 360; // time stop
const COOLDOWN_BARS = 30; // quiet bars after a sell
const FALLBACK_BAR = 720; // halfway: start accepting the shallow dip
const FALLBACK_TRAIL_BARS = 60;
const FALLBACK_DIP_BPS = 50n; // 0.5% below the 60-bar high
const NO_BUY_AFTER_BAR = 1350; // last 90 bars: no new entries
const MAX_SLIPPAGE_BPS = 300; // 3%: far above any 1-minute gap seen
const BPS = 10_000n;

// Recent closes, oldest first, capped at TRAIL_BARS entries.
const closes: bigint[] = [];
// Fill price of the open position (0 when flat), and the seq of the
// batch the buy's fill was observed on (the fill bar's seq).
let entryPrice = 0n;
let entryBar = -1;
// Seq of the batch the last sell's fill was observed on; -1 until then.
let lastSellBar = -1;
// Filled trades so far (buys + sells). The fallback keys off this.
let trades = 0;
// A buy sent on the previous batch, awaiting its fill report.
let pendingBuy = false;

function trailingHigh(window: number): bigint {
  let high = 0n;
  const start = closes.length > window ? closes.length - window : 0;
  for (let i = start; i < closes.length; i++) {
    if (closes[i]! > high) high = closes[i]!;
  }
  return high;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    const bar = state.latest.get(SYMBOL);
    if (bar === undefined) return [];
    const close = BigInt(bar.c);

    // Fold in this batch's fills first: they report the orders sent on
    // the previous batch, filled at this bar's open.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL) continue;
      if (fill.side === 'buy' && fill.status === 'filled') {
        entryPrice = BigInt(fill.price);
        // NOTE: fill.fill_bar is the fill bar's close time in ms, NOT its
        // seq. Bar counts here use the seq of the batch the fill arrived
        // in, which is the fill bar's seq.
        entryBar = state.seq;
        trades += 1;
        pendingBuy = false;
      } else if (fill.side === 'buy') {
        // Rejected (cash, slippage, no bar): free to try again.
        pendingBuy = false;
      } else if (fill.side === 'sell' && fill.status === 'filled') {
        entryPrice = 0n;
        entryBar = -1;
        lastSellBar = state.seq;
        trades += 1;
      }
    }

    const holding = state.positions.get(SYMBOL)?.qty ?? 0n;
    const orders: Array<BuyInput | SellInput> = [];

    if (holding > 0n && entryPrice > 0n) {
      // Exit checks, all measured from the actual fill price.
      const gainBps = ((close - entryPrice) * BPS) / entryPrice;
      const heldBars = state.seq - entryBar;
      if (gainBps >= TARGET_BPS || gainBps <= -STOP_BPS || heldBars >= MAX_HOLD_BARS) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: holding, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
      closes.push(close);
      return orders;
    }

    // Flat: consider an entry. The position must be truly flat (no
    // pending buy still in flight) and the cooldown must have passed.
    if (pendingBuy || holding > 0n) {
      closes.push(close);
      return [];
    }
    if (state.warmingUp || state.seq >= NO_BUY_AFTER_BAR) {
      closes.push(close);
      return [];
    }
    if (lastSellBar >= 0 && state.seq - lastSellBar < COOLDOWN_BARS) {
      closes.push(close);
      return [];
    }

    const high = trailingHigh(TRAIL_BARS);
    let buy = false;
    if (high > 0n && close * BPS <= high * (BPS - DIP_BPS)) {
      buy = true;
    } else if (trades === 0 && state.seq >= FALLBACK_BAR) {
      const shortHigh = trailingHigh(FALLBACK_TRAIL_BARS);
      if (shortHigh > 0n && close * BPS <= shortHigh * (BPS - FALLBACK_DIP_BPS)) {
        buy = true;
      }
    }

    if (buy) {
      const cash = state.cash;
      if (cash >= BigInt(state.hello.fees.min_notional_quote_units)) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: cash, max_slippage_bps: MAX_SLIPPAGE_BPS });
        pendingBuy = true;
      }
    }

    closes.push(close);
    if (closes.length > TRAIL_BARS) closes.splice(0, closes.length - TRAIL_BARS);
    return orders;
  },
});
