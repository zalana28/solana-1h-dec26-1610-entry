// Breadth Rotation — deterministic hourly paper bot for make.fun
// "Solana 1H Bar Paper Sprint (Dec 26)" (bars-replay/v1,
// solana-bars-1h, final 72h window, ranked by net PnL vs buy-and-hold).
//
// Fresh strategy, distinct from both a washout buyer and a breakout
// chaser: a scheduled cross-sectional rotation. Every 8 scored bars
// it ranks the seven names by risk-adjusted momentum — 18h return per
// unit of hourly volatility, with a 6h tilt so stale strength decays —
// and holds only the top two, and only while market breadth confirms
// (at least 4 of 7 names above their 20-bar mean and the leaders'
// scores clearly positive; a held name still in the top 3 is kept,
// hysteresis that cuts churn). Weak breadth means cash; no breadth
// means cash, which is the defence against the buy-and-hold baseline
// in a falling final window. Between rotations a trailing stop and a
// hard stop cut a leader that rolls over before the next rebalance.
//
// Guardrails: <=24% of equity per name (inside the 25% weight cap),
// <=2 names, <=40% total exposure, modelled
// pool impact <=80 bps per order, hard stop -3.5%, trailing stop
// -2.6% off the post-entry peak, take-profit +7%, a portfolio
// drawdown brake (equity 8% below peak: liquidate, sit out 12 bars,
// then halve size), a 48-order lifetime cap, and rotation itself
// guarantees order flow for the 8-trade guardrail. Sells and buys in
// one reply are sized so buys never depend on same-reply sell
// proceeds (exposure cap keeps a large cash reserve). No clock,
// randomness or network; ties break by symbol name.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const REBALANCE_EVERY = 8;    // scored bars between rotations
const TOP_N = 2;
const SIZE_STRONG = 0.20;     // per name when breadth >= 4
const SIZE_WEAK = 0.12;       // per name when breadth == 3
const HARD_STOP = -0.035;
const TRAIL_STOP = -0.026;
const TAKE_PROFIT = 0.07;
const MAX_IMPACT_BPS = 80n;
const MAX_ORDERS = 48;
const DD_BRAKE = 0.08;
const SLIP_BUY = 180;
const SLIP_SELL = 350;

const closes = new Map<string, number[]>();
const entrySeq = new Map<string, number>();
const peakPx = new Map<string, number>();
const pendingBuy = new Set<string>();
let ordersSent = 0;
let peakEquity = 0;
let brakeUntil = -1;
let sizeScale = 1;
let lastRotation = -999;

function score(symbol: string): number | null {
  const cs = closes.get(symbol) ?? [];
  if (cs.length < 20) return null;
  const last = cs[cs.length - 1]!;
  const ret18 = last / cs[cs.length - 19]! - 1;
  const ret6 = last / cs[cs.length - 7]! - 1;
  const rs: number[] = [];
  for (let i = cs.length - 18; i < cs.length; i++) rs.push(Math.log(cs[i]! / cs[i - 1]!));
  const m = rs.reduce((a, b) => a + b, 0) / rs.length;
  const vol = Math.sqrt(rs.reduce((a, r) => a + (r - m) ** 2, 0) / rs.length) || 0.01;
  // Risk-adjusted 18h strength, 6h tilt, small penalty for a name that
  // has already run very far in 18h (late-entry / exhaustion guard).
  return ret18 / (vol * Math.sqrt(18) + 0.02) + 1.5 * ret6 - Math.max(0, ret18 - 0.09);
}
function aboveMean(symbol: string): boolean {
  const cs = closes.get(symbol) ?? [];
  if (cs.length < 20) return false;
  const w = cs.slice(-20);
  return cs[cs.length - 1]! > w.reduce((a, b) => a + b, 0) / w.length;
}

await runBars({
  onBatch(state, batch) {
    for (const bar of batch.bars) {
      const arr = closes.get(bar.symbol) ?? [];
      arr.push(Number(bar.c));
      if (arr.length > 96) arr.shift();
      closes.set(bar.symbol, arr);
    }
    for (const fill of batch.fills) if (fill.side === 'buy') pendingBuy.delete(fill.symbol);
    if (state.warmingUp) return [];

    const seq = state.seq;
    const scored = seq - state.warmupBars;
    const equity = Number(state.equity);
    const minNotional = Number(state.hello.fees.min_notional_quote_units);
    peakEquity = Math.max(peakEquity, equity);
    const heldValue = (s: string): number => {
      const p = state.positions.get(s);
      return p ? Number(state.value(s, p.qty)) : 0;
    };

    const orders: OrderInput[] = [];
    let cashLeft = Number(state.cash);
    const sellAll = (symbol: string): boolean => {
      const p = state.positions.get(symbol);
      if (!p || p.qty <= 0n || ordersSent + orders.length >= MAX_ORDERS) return false;
      orders.push({ side: 'sell', symbol, qty: p.qty, max_slippage_bps: SLIP_SELL });
      entrySeq.delete(symbol); peakPx.delete(symbol);
      return true;
    };
    const buy = (symbol: string, fraction: number): boolean => {
      if (ordersSent + orders.length >= MAX_ORDERS) return false;
      const room = Number(state.weightRoom(symbol)) * 0.98;
      const notional = Math.floor(Math.min(fraction * sizeScale * equity, room, cashLeft * 0.98));
      if (notional < minNotional) return false;
      const impact = state.impactBps(symbol, BigInt(notional));
      if (impact !== null && impact > MAX_IMPACT_BPS) return false;
      orders.push({ side: 'buy', symbol, notional_quote_units: BigInt(notional), max_slippage_bps: SLIP_BUY });
      cashLeft -= notional;
      pendingBuy.add(symbol);
      if (!entrySeq.has(symbol)) entrySeq.set(symbol, seq);
      const cs = closes.get(symbol);
      if (cs?.length) peakPx.set(symbol, cs[cs.length - 1]!);
      return true;
    };

    // Portfolio drawdown brake.
    if (peakEquity > 0 && equity < peakEquity * (1 - DD_BRAKE) && seq >= brakeUntil) {
      for (const s of [...state.positions.keys()].sort()) sellAll(s);
      brakeUntil = seq + 12;
      sizeScale = 0.5;
      peakEquity = equity;
      ordersSent += orders.length;
      return orders.slice(0, state.hello.caps.max_orders_per_bar);
    }

    // Between-rotation exits.
    const stopped = new Set<string>();
    for (const [symbol, pos] of [...state.positions.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const cs = closes.get(symbol) ?? [];
      const last = cs[cs.length - 1];
      if (last === undefined) continue;
      peakPx.set(symbol, Math.max(peakPx.get(symbol) ?? last, last));
      const unreal = pos.cost > 0n ? heldValue(symbol) / Number(pos.cost) - 1 : 0;
      const offPeak = last / (peakPx.get(symbol) ?? last) - 1;
      const age = seq - (entrySeq.get(symbol) ?? seq);
      if (unreal <= HARD_STOP || unreal >= TAKE_PROFIT || (age >= 3 && offPeak <= TRAIL_STOP)) {
        if (sellAll(symbol)) stopped.add(symbol);
      }
    }
    if (seq < brakeUntil) { ordersSent += orders.length; return orders; }

    // Scheduled rotation. First rotation as soon as 20 bars of history
    // exist (warm-up bars count as history), then every 6 scored bars.
    const ready = state.hello.symbols.every((s) => (closes.get(s.symbol)?.length ?? 0) >= 20);
    if (ready && scored - lastRotation >= REBALANCE_EVERY) {
      lastRotation = scored;
      const ranked = state.hello.symbols
        .map((s) => ({ symbol: s.symbol, sc: score(s.symbol) ?? -Infinity }))
        .sort((a, b) => b.sc - a.sc || a.symbol.localeCompare(b.symbol));
      const breadth = state.hello.symbols.filter((s) => aboveMean(s.symbol)).length;
      const top = ranked.filter((r) => r.sc > 0.15).slice(0, TOP_N).map((r) => r.symbol);
      const keep = ranked.slice(0, 3).map((r) => r.symbol).filter((s) => state.positions.has(s));
      const leaders = breadth >= 4 ? [...new Set([...keep, ...top])].slice(0, TOP_N) : [];
      const size = breadth >= 4 ? SIZE_STRONG : SIZE_WEAK;
      // Sell anything held that is no longer a leader.
      for (const s of [...state.positions.keys()].sort()) {
        if (!leaders.includes(s) && !stopped.has(s)) sellAll(s);
      }
      // Buy leaders not already held/pending. Cash reserve (exposure
      // cap <=40%) means these never rely on same-reply sell proceeds.
      for (const s of leaders) {
        if (!state.positions.has(s) && !pendingBuy.has(s) && !stopped.has(s)) buy(s, size);
      }
    }

    // Minimum-trades fallback: if breadth never confirmed and fewer
    // than 10 orders have gone out by scored bar 44, take the top
    // scored name in a 10% clip every 8 bars (normal exits apply), so
    // the 8-trade guardrail survives a dead final window.
    if (orders.length === 0 && scored >= 44 && scored % 8 === 4 && ordersSent < 10 && ready) {
      const ranked = state.hello.symbols
        .map((s) => ({ symbol: s.symbol, sc: score(s.symbol) ?? -Infinity }))
        .sort((x, y) => y.sc - x.sc || x.symbol.localeCompare(y.symbol));
      const pick = ranked.find((r) => !state.positions.has(r.symbol) && !pendingBuy.has(r.symbol));
      if (pick) buy(pick.symbol, 0.10);
    }

    ordersSent += orders.length;
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
