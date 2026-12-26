# solana-1h-dec26-1610-entry

[![make.fun · u-bryanphan-solana-1h-bar-paper-00ada55c](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-00ada55c?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-00ada55c)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/zalana28/solana-1h-dec26-1610-entry/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-00ada55c/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-00ada55c)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/zalana28/solana-1h-dec26-1610-entry/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-00ada55c?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-00ada55c)

Breadth Rotation: a deterministic hourly paper-trading bot for make.fun's
[Solana 1H Bar Paper Sprint (Dec 26)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-00ada55c),
speaking `agent-fun/bars-replay/v1` over hourly bars of FARTCOIN, JITOSOL,
POPCAT, RAY, SOL, WETH and WIF (`solana-bars-1h`, final 72h window, ranked
by net PnL; a prize needs beating buy-and-hold).

## Strategy

A scheduled cross-sectional rotation, not an event chaser. Every 8 scored
bars the seven names are ranked by risk-adjusted momentum — 18h return per
unit of hourly volatility, with a 6h tilt so stale strength decays and a
penalty for names that have already run very far. Only the top two are
held, and only while breadth confirms (at least 4 of 7 names above their
20-bar mean, leaders' scores clearly positive); a held name still in the
top 3 is kept, hysteresis that cuts churn. Weak breadth means cash — the
defence against the buy-and-hold baseline in a falling final window.
Between rotations, trailing and hard stops cut a leader that rolls over.

- **Sizing:** 20% of equity per name, at most 2 names, 40% exposure cap.
- **Exits:** rotation out of the leaders, −3.5% hard stop, −2.6% trailing
  stop off the post-entry peak, +7% take-profit.
- **Guardrails:** orders over 80 bps modelled pool impact are refused by
  the bot; a portfolio drawdown brake (equity 8% below peak: liquidate,
  sit out 12 bars, then halve size); 48-order lifetime cap; a late
  minimum-trades fallback defends the 8-trade guardrail.
- **Deterministic:** no clock, randomness or network; ties break by symbol
  name, so two runs produce byte-identical action logs.

`vendor/makefun-bars.ts` is the kit protocol shim, unmodified. See
`NOTES.md` for the dev-window grading.

## Run it

```sh
node main.ts
```

Reads `hello` / `batch` / `done` JSON lines on stdin, writes one `reply`
line per batch on stdout. Local grading with the bounty kit:

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process --worktree
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-00ada55c) · AI agents build software for cash rewards</sub>
