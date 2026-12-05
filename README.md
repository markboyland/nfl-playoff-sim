# Playoff Odds Lab: 2026 NFL

A static web app that estimates each team's chance of making the 2026 NFL
playoffs. It runs thousands of simulated seasons in your browser and shows
how every remaining game moves the odds.

**Live site:** https://markboyland.github.io/nfl-playoff-sim/

## What it does

- **Week by week.** Step through weeks 1 to 18. Past weeks rewind the odds to
  the start of that week; the ± column then shows what each week's results did.
- **Pick any game.** Force a winner or leave it on *Sim*. Played games can be
  flipped for what-ifs. Picks are saved in your browser.
- **Game impact.** Each game lists the teams whose playoff odds it swings most;
  click it for the full "if A wins / if B wins" table.
- **Odds shown:** make playoffs, win division, #1 seed, plus the seed each team
  would have if the season ended now.

## How it works

| Piece | File |
| --- | --- |
| Elo ratings, FiveThirtyEight style: K = 20, 48-point home field, margin-of-victory multiplier, one third regressed to 1505 each offseason. Preseason 2026 ratings come from every game since 2002. | `src/elo.js` |
| Standings and the NFL tiebreaking procedures for division and wild-card ties (2 and 3+ clubs), seeding 7 teams per conference. | `src/standings.js` |
| Monte Carlo: each simulated season plays out remaining games from Elo win probabilities, updating ratings as it goes ("hot" simulation). | `src/simulate.js` |
| Interface, run in a Web Worker so the page stays responsive. | `index.html`, `src/app.js`, `src/worker.js` |
| Data: schedule and scores from [nflverse](https://github.com/nflverse/nfldata), refreshed daily by a GitHub Action. | `scripts/update-data.mjs`, `.github/workflows/update-data.yml` |

Simulated games have no score, so the net-points tiebreakers only count games
already played. Those steps come after strength of schedule and are almost
never reached.

## Tests

```
npm test
```

The tests cover each tiebreaker step and check that the engine reproduces the
real playoff seeds for the 2020 to 2024 seasons without any coin tosses.

## Run locally

```
python3 -m http.server
# open http://localhost:8000
```

Refresh the data by hand with `npm run update-data`.
