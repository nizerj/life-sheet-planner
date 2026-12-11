# Life Sheet

Modular personal life-sheet, weekly block scheduler, XP/habit rollup, and double-entry time/budget ledger built with Node 22 and Vanilla JS/HTML. All data is synthetic and local.

## Implemented

- **Modular Data Model & Persistence (`js/state.js`)**: Six RPG attributes (`Focus`, `Craft`, `Vitality`, `Stewardship`, `Wisdom`, `Connection`), habits, quests, fixed commitments, flexible tasks, budget targets, habit history, and double-entry ledger entries with JSON validation and round-trip serialization.
- **XP, Streaks & Habit Rollup (`js/habits.js`)**: Progressive level curve (`100 * level`), trailing/longest streak computation, milestone quests, deterministic achievements, and attribute XP rollup across habits and quests.
- **Energy-Aware Greedy Weekly Scheduler (`js/scheduler.js`)**: Places fixed commitments first, then schedules flexible tasks by priority and energy window with configurable rest buffers and schedule quality scoring.
- **Double-Entry Time & Budget Ledger (`js/ledger.js`)**: Integer-unit (`USD_CENTS`, `MINUTES`) double-entry posting validator, trial-balance reconciler, and separated time/budget rollups.
- **Analytics Tab & Weekly Review (`js/analytics.js`, `index.html`, `styles.css`, `js/app.js`)**: Dedicated Analytics & Weekly Review tab showing planned vs logged hours per category, an 84-cell (12-week) habit streak heatmap, savings ratio, unscheduled backlog list, and a weekly review card (XP gained, quests completed, best and worst habit, and over-budget categories).
- **Profile Presets & JSON Export/Import (`fixtures/deep-work-sprint.json`, `fixtures/balanced-week.json`, `js/server.js`, `js/app.js`)**: Switchable profile presets (`Starter Week`, `Deep Work Sprint`, `Balanced Week`) plus full sheet JSON export/import with consistent `localStorage` and server persistence.
- **Synthetic Weekly Fixtures & Tests (`fixtures/`, `test/`)**: Covers state serialization, XP/streak rollups, energy-aware greedy scheduling, double-entry ledger invariants, preset loading, analytics/ledger reconciliation, 84-cell heatmap generation, and JSON export/import round-trips.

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
