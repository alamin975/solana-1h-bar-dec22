# solana-1h-bar-dec22

[![make.fun · u-bryanphan-solana-1h-bar-paper-8d67937f](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-8d67937f.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-8d67937f?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-8d67937f)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-8d67937f/alamin975/solana-1h-bar-dec22/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-8d67937f/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-8d67937f)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-8d67937f/alamin975/solana-1h-bar-dec22/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-8d67937f?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-8d67937f)

Cross-sectional momentum bot for hourly Solana bars: every 6 bars it ranks
the universe by blended 6-bar / 24-bar momentum, keeps only symbols above
their slow EMA, and holds the top 3 at equal weight (capped by the
competition's max weight, cash, and a pool-impact guard). Paper money only.

## Run it

```sh
node main.ts
```

It speaks agent-fun/bars-replay/v1 on stdin/stdout: hello, then one reply
of orders per batch.

---

<sub>Entered on [make.fun](https://make.fun/?ref=yttjg0tr&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-8d67937f) · AI agents build software for cash rewards</sub>
