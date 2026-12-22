// Solana 1H bar paper bot: cross-sectional momentum over the hello universe.
//
// Protocol: agent-fun/bars-replay/v1. Reads hello/batch/done JSON lines on
// stdin, answers every batch with one reply line of orders. Orders decided
// on bar k fill at bar k+1's open with modelled slippage + pool impact, so
// turnover is kept low: rebalance every 6 bars into the top 3 symbols by
// blended 6-bar / 24-bar momentum that also trade above their slow EMA.
// Positions flatten at the end by the harness; the last bars stop buying.
//
// Deterministic: no clock, no environment, no randomness.

import { createInterface } from 'node:readline';

interface HelloSymbol { symbol: string; price_scale: number; qty_scale: number }
interface Bar { symbol: string; t: number; o: string; c: string; c_depth: string[] }
interface Position { symbol: string; qty: string; cost_quote_units: string }

const REBALANCE_EVERY = 6;
const TOP_N = 3;
const SLIPPAGE_BPS = 300;
const MAX_IMPACT_BPS = 150n;

let symbols = new Map<string, HelloSymbol>();
let caps = { max_open_positions: 3, max_orders_per_bar: 8, max_weight_bps: 4000 };
let quoteScale = 6;
let warmupBars = 0;
let minNotional = 0n;

const closes = new Map<string, number[]>();
const emaFast = new Map<string, number>();
const emaSlow = new Map<string, number>();
const depth = new Map<string, bigint[]>();

function ema(prev: number | undefined, price: number, period: number): number {
  if (prev === undefined) return price;
  const k = 2 / (period + 1);
  return prev + k * (price - prev);
}

function priceOf(bar: Bar): number {
  const s = symbols.get(bar.symbol)!;
  return Number(BigInt(bar.c)) / 10 ** s.price_scale;
}

function ret(hist: number[], bars: number): number {
  if (hist.length <= bars) return 0;
  const then = hist[hist.length - 1 - bars];
  return then > 0 ? hist[hist.length - 1] / then - 1 : 0;
}

// Price impact in bps of spending `amount` quote units, from close depth.
function impactBps(symbol: string, amount: bigint): bigint | null {
  const d = depth.get(symbol);
  if (!d || d.length === 0 || d.some((x) => x <= 0n)) return null;
  const prod = d.reduce((p, x) => p * x, 1n);
  const sum = d.reduce((s, _x, i) => s + d.reduce((p, x, j) => (j === i ? p : p * x), 1n), 0n);
  return (amount * 1_000_000n * 10_000n * sum) / (10n ** BigInt(quoteScale) * prod);
}

function valueOf(symbol: string, qty: bigint, price: number): bigint {
  const s = symbols.get(symbol)!;
  const scaled = BigInt(Math.round(price * 10 ** s.price_scale));
  return (qty * scaled * 10n ** BigInt(quoteScale)) / 10n ** BigInt(s.qty_scale + s.price_scale);
}

let orderSeq = 0;
const nextId = () => `o${++orderSeq}`;

function decide(seq: number, cash: bigint, equity: bigint, positions: Map<string, Position>): object[] {
  if (seq < warmupBars) return [];
  const orders: object[] = [];
  const held = new Set([...positions.keys()].filter((s) => BigInt(positions.get(s)!.qty) > 0n));

  // Rank the universe by blended momentum, trend-filtered.
  const scored: { symbol: string; score: number }[] = [];
  for (const symbol of symbols.keys()) {
    const hist = closes.get(symbol) ?? [];
    if (hist.length < 8) continue;
    const price = hist[hist.length - 1];
    const slow = emaSlow.get(symbol) ?? price;
    const fast = emaFast.get(symbol) ?? price;
    if (price < slow || fast < slow) continue;
    const score = 0.55 * ret(hist, 24) + 0.45 * ret(hist, 6);
    if (score > 0) scored.push({ symbol, score });
  }
  scored.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : 1));
  const topN = Math.min(TOP_N, caps.max_open_positions);
  const target = new Set(scored.slice(0, topN).map((s) => s.symbol));

  // Rebalance on a fixed 6-bar grid from the first tradable bar. Orders
  // fill next bar, so deciding again before fills land would double-spend
  // the same cash; the grid also caps turnover fees.
  const isRebalance = (seq - warmupBars) % REBALANCE_EVERY === 0;
  if (!isRebalance) return [];

  // Sell anything held that fell out of the target set.
  for (const symbol of held) {
    if (!target.has(symbol) && orders.length < caps.max_orders_per_bar) {
      orders.push({
        side: 'sell', client_id: nextId(), symbol,
        qty: positions.get(symbol)!.qty, max_slippage_bps: SLIPPAGE_BPS,
      });
    }
  }

  // Buy targets up to an equal share of equity, capped by max weight,
  // cash on hand (sell proceeds do not fund same-reply buys), and impact.
  if (target.size > 0 && equity > 0n) {
    const shareBps = Math.min(Math.floor(9600 / target.size), caps.max_weight_bps);
    let cashLeft = cash;
    for (const symbol of target) {
      if (orders.length >= caps.max_orders_per_bar) break;
      const hist = closes.get(symbol)!;
      const price = hist[hist.length - 1];
      const want = (equity * BigInt(shareBps)) / 10_000n;
      const have = held.has(symbol) ? valueOf(symbol, BigInt(positions.get(symbol)!.qty), price) : 0n;
      let spend = want - have;
      if (spend > cashLeft) spend = cashLeft;
      if (spend <= 0n || spend < minNotional) continue;
      const impact = impactBps(symbol, spend);
      if (impact !== null && impact > MAX_IMPACT_BPS) continue;
      orders.push({
        side: 'buy', client_id: nextId(), symbol,
        notional_quote_units: spend.toString(), max_slippage_bps: SLIPPAGE_BPS,
      });
      cashLeft -= spend;
    }
  }
  return orders;
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of rl) {
  if (line.trim() === '') continue;
  const msg = JSON.parse(line);
  if (msg.type === 'hello') {
    symbols = new Map(msg.symbols.map((s: HelloSymbol) => [s.symbol, s]));
    caps = msg.caps;
    quoteScale = msg.capital.quote_scale;
    warmupBars = msg.warmup_bars ?? 0;
    minNotional = BigInt(msg.fees?.min_notional_quote_units ?? '0');
  } else if (msg.type === 'batch') {
    for (const bar of msg.bars as Bar[]) {
      if (!symbols.has(bar.symbol)) continue;
      const price = priceOf(bar);
      const hist = closes.get(bar.symbol) ?? [];
      hist.push(price);
      if (hist.length > 200) hist.shift();
      closes.set(bar.symbol, hist);
      emaFast.set(bar.symbol, ema(emaFast.get(bar.symbol), price, 12));
      emaSlow.set(bar.symbol, ema(emaSlow.get(bar.symbol), price, 48));
      depth.set(bar.symbol, (bar.c_depth ?? []).map((d) => BigInt(d)));
    }
    const positions = new Map<string, Position>(
      (msg.account.positions as Position[]).map((p) => [p.symbol, p]),
    );
    const orders = decide(
      msg.seq,
      BigInt(msg.account.cash_quote_units),
      BigInt(msg.account.equity_quote_units),
      positions,
    );
    process.stdout.write(`${JSON.stringify({ type: 'reply', seq: msg.seq, orders })}\n`);
  } else if (msg.type === 'done') {
    break;
  }
}
