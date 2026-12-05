# Playoff Odds Lab: 2026 NFL

A static web app that estimates each team's chance of making the 2026 NFL
playoffs. It runs thousands of simulated seasons in your browser and shows
how every remaining game moves the odds.

**Live site:** https://markboyland.github.io/nfl-playoff-sim/

## What it does

- **All 32 teams in one grid,** color coded orange for AFC and blue for NFC,
  ranked by record, with
  the seed they would get if the season ended now, a projected record, and
  odds to make the playoffs, win the division, get the bye and win the Super
  Bowl (the full 14-team bracket is simulated with Elo).
- **A column per remaining week.** Each cell shows that week's opponent
  (`@` for away games) and the opponent's Elo rating.
- **Pick any game.** Click an opponent to choose Win, Loss or Simulate. The
  popup shows the Elo win chance and the team's playoff odds with a win or a
  loss. Picks are saved in your browser.
- **Browse past weeks.** ◀ ▶ slide the week columns back to show past
  results and scores. Browsing never changes the odds. Click a past result
  to flip it and see what the odds would have been.
- **Team pages.** Click a team for its row and a pivotal-game analysis: its
  biggest games, series against the same opponent, what final record gets it
  in, and the other teams' games to root for. Each figure is a conditional
  share of the simulated seasons (`src/analysis.js`).
- **Elo updates as the season moves.** Real games use the margin of victory;
  picked and simulated games (playoffs included) move both
  teams' ratings by K × (result − expected).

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
