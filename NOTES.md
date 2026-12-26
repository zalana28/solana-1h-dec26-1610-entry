# Notes — solana-1h-dec26

Bounty: `u-bryanphan-solana-1h-bar-paper-00ada55c` (Solana 1H Bar Paper Sprint,
Dec 26), deadline 2026-12-28T00:00Z, pot $2.06, top 10 paid, free entry.
Template `solana-bars-1h`, harness `bars-replay/v1`, final window 72
hourly bars, ranked by net PnL; guardrails at least 8 trades and max
drawdown at most 25%, prize needs net PnL above buy-and-hold.

## Design choices

- Scheduled rotation every 8 scored bars into the top 2 by
  risk-adjusted momentum (18h return / volatility, 6h tilt, exhaustion
  penalty past +9% in 18h). Ranking by return alone buys the most
  volatile meme; dividing by volatility keeps SOL/JITOSOL competitive
  with the memes on a risk basis.
- Breadth gate ≥4/7 above 20-bar means: the first version (breadth ≥3,
  6-bar rotation, 24% clips, no hysteresis) graded −$331.22 on dev with
  $72.70 fees — churn into weak breadth was the loss source. One tuning
  iteration (breadth ≥4, 8-bar rotation, 20% clips, top-3 hysteresis,
  score floor) is what ships.
- 40% exposure cap is deliberate: over a 72h final the prize gate is
  beating buy-and-hold, and holding cash through a falling tape beats
  it by construction; the cost is lagging a clean rally.
- Drawdown brake at −8% from peak, 80 bps impact self-refusal, 48-order
  cap. Minimum-trades fallback from scored bar 44 (top-scored name, 10%
  clip, every 8 bars) if under 10 orders sent, so a dead final window
  still meets the 8-trade guardrail. Deterministic, ties by symbol
  name; `vendor/makefun-bars.ts` is the kit SDK, unmodified — no kit
  download was needed, the vendored interface from the Dec 25
  solana-bars-1h entries is the same template.

## Dev-window result (kit grade-local, process driver, 2026-12-26)

Graded with the Dec 25 `solana-bars-1h` kit (`solana-1h-0814-kit`, same
house template; dataset `solana-bars-1h-01-dev`, 952 bars / 136 hourly
bars per symbol, a broad selloff). This is a local dev proxy, not the
unseen final 72h window.

| Bot | Net PnL (USDC) | Max DD | Trades |
| --- | ---: | ---: | ---: |
| This entry | −50.73 | 2.57% | 18 |
| Buy-and-hold baseline | −869.34 | 10.92% | 7 |

Guardrails met (18 ≥ 8 trades, 2.57% ≤ 25% drawdown), 0 rejected orders,
win rate 0.40, fees $33.95, 5 symbols traded. Margin over buy-and-hold
on dev: +818.61 USDC. The grader's two executions plus its L1 regrade
reproduced byte for byte (action-log sha256
`f51101841beaa3b7abdf672941a4ffed75b50d04e75c56ed982ed6898707e361`).
Caveat: dev is a falling tape, which flatters a cash-default rotation
versus buy-and-hold; in a one-way rally the breadth gate and 40% cap
lag the baseline, and rotation can whipsaw if leadership flips every
8 hours. The bet is capital preservation plus concentrated leader
exposure over 72 hours.
