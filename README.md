# BTC Dip-Buy Bot — btc-race-24h-20261201-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/tothimai196xx-lgtm/makefun-btc-dip-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/tothimai196xx-lgtm/makefun-btc-dip-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A mean-reversion bot that trades Coinbase Wrapped BTC (cbBTC) on 1-minute
bars for the make.fun 24-hour BTC race. Long only, $1,000 paper start.

## Strategy

cbBTC grinds for long stretches and only rarely pulls back hard, while a
full-size round trip costs ~26 bps in fees, slippage and pool impact. So
the bot trades rarely, and only on pullbacks big enough to be worth
catching:

- **Buy** when the close falls at least **1.5%** below the highest close
  of the last 240 bars (4 hours). One full-size buy, all cash in.
- **Sell** when the close is **0.9%** above the buy's fill price, or
  **1.2%** below it (hard stop), or after **360 bars** held — whichever
  comes first. A 30-bar cooldown follows every sell.
- **Fallback:** if no trade has happened by bar 720, a shallower **0.5%**
  dip below the 60-bar high is enough to buy. A bot that never trades
  fails the race guardrail outright, so one late trade beats sitting out.
- No new buys in the last 90 bars.

## Results on the published dev window (1,440 bars)

Graded locally with the kit's exact harness (`makefun grade-local`):

- Net PnL: **+16.27 USDC** (dev gate: > 0 required)
- Trades: 4 (2 round trips)
- Max drawdown: 0.79%
- Net PnL at 2x fees: +14.65 USDC

Walk-forward checks (same rules, fresh $1,000 each fold):

- Bars 0–480: +7.25 USDC
- Bars 721–1440: +8.97 USDC
- Bars 961–1440: +8.97 USDC

The two round trips were a dip at bar 149 (+7.25) and a dip at bar 1201
(+9.02). No parameter in the winning region was tuned to a single spike:
dip 1.4–1.6% with target 0.8–1.0% all clear +12 to +18 USDC on the dev
window with drawdown under 1%.

## Run

```sh
node main.ts   # speaks agent-fun/bars-replay/v1 on stdin/stdout
```

Standard library only. `vendor/makefun-bars.ts` is a byte-identical copy
of the kit's SDK shim. No clock, no randomness, no network — two runs on
the same bars produce the same orders.

## License

MIT. See `LICENSE`.
