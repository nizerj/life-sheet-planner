# Life Sheet

Modular personal life-sheet, weekly block scheduler, XP/habit rollup, and double-entry time/budget ledger built with Node 22 and Vanilla JS/HTML. All data is synthetic and local.

## Implemented Baseline (v0.1)

- **Modular Data Model & Persistence (`js/state.js`)**: Attributes (`Focus`, `Craft`, `Vitality`, `Stewardship`), habits, quests, fixed commitments, flexible tasks, and double-entry ledger entries with JSON validation.
- **XP, Streaks & Habit Rollup (`js/habits.js`)**: Progressive level curve (`100 * level`), trailing/longest streak computation, and attribute XP rollup across habits and quests.
- **Greedy First-Fit Weekly Scheduler (`js/scheduler.js`)**: Naive v0 time-block placer scheduling fixed commitments first and fitting flexible tasks by priority into the earliest open slots.
- **Double-Entry Time & Budget Ledger (`js/ledger.js`)**: Integer-unit (`USD_CENTS`, `MINUTES`) double-entry posting validator and trial-balance reconciler.
- **Interactive Chrome Dashboard (`index.html`, `styles.css`, `js/app.js`, `js/server.js`)**: Live week-grid, attribute XP bars, habit day toggles, quest completion checkboxes, and ledger reconciliation view.
- **Synthetic Weekly Fixture (`fixtures/synthetic-week.json`) & Tests (`test/`)**: Covers state serialization, XP/streak rollups, greedy scheduling collisions, and double-entry ledger invariants.

## Running Locally

Start the local web UI server:

```bash
npm start
# Open http://127.0.0.1:4102 in Chrome
```

Run the unit test suite:

```bash
npm test
```

## Remaining 8+ Hour Roadmap (Hard Problem / C2)

1. **Constraint-Satisfaction & Preference-Scoring Weekly Scheduler**: Replace greedy first-fit with a branch-and-bound / CP-style solver supporting recurring-rule expansion, hard deadlines, rest buffers, energy windows, and context-switch penalties.
2. **Double-Entry Rollup Query Engine**: Implement a SQL-like grouping/filtering/rollup engine over time and currency accounts that reconciles large synthetic ledgers to exact integer zero.

### Done When

- Weekly scheduler achieves total preference/objective score within **2%** of an OR-Tools reference across **500** conflicted synthetic weeks in **< 1 second**.
- Double-entry time/budget rollup engine reconciles **100,000** synthetic entries to exact zero (`USD_CENTS` and `MINUTES` net trial balance `== 0`) with verified multi-dimensional group-by queries.
