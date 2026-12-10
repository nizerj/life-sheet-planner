import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer, listPresets, loadPresetSheet } from '../js/server.js';
import { buildAnalytics } from '../js/analytics.js';
import { parseLifeSheet, serializeLifeSheet, DAYS } from '../js/state.js';
import { reconcileLedger } from '../js/ledger.js';

async function withServer(fn) {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('profile presets list and load cleanly with balanced ledgers', async () => {
  const presets = listPresets();
  const ids = presets.map((p) => p.id);
  assert.deepEqual(ids, ['synthetic-week', 'deep-work-sprint', 'balanced-week']);

  for (const id of ids) {
    const sheet = loadPresetSheet(id);
    assert.ok(sheet.profile.name.length > 0);
    assert.ok(sheet.habits.length > 0);
    assert.ok(sheet.ledger.length > 0);
    const ledgerCheck = reconcileLedger(sheet.ledger);
    assert.equal(ledgerCheck.balanced, true, `Preset ${id} ledger must be balanced`);
  }

  await withServer(async (baseUrl) => {
    const listRes = await fetch(`${baseUrl}/api/presets`);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.presets.length, 3);

    const loadRes = await fetch(`${baseUrl}/api/preset/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetId: 'deep-work-sprint' }),
    });
    assert.equal(loadRes.status, 200);
    const loaded = await loadRes.json();
    assert.equal(loaded.activePreset, 'deep-work-sprint');
    assert.equal(loaded.sheet.profile.name, 'Maya Lin');

    const badRes = await fetch(`${baseUrl}/api/preset/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetId: 'nonexistent-preset' }),
    });
    assert.equal(badRes.status, 400);
  });
});

test('analytics totals match ledger time/budget rollups and surface weekly review metrics', () => {
  for (const id of ['synthetic-week', 'deep-work-sprint', 'balanced-week']) {
    const sheet = loadPresetSheet(id);
    const analytics = buildAnalytics(sheet);

    const sumLoggedMin = analytics.categoryHours.categories.reduce(
      (acc, row) => acc + row.loggedMinutes,
      0
    );
    const sumPlannedMin = analytics.categoryHours.categories.reduce(
      (acc, row) => acc + row.plannedMinutes,
      0
    );

    assert.equal(sumLoggedMin, analytics.ledgerSummary.timeRollup.totalAllocatedMinutes);
    assert.equal(
      analytics.categoryHours.totalLoggedHours,
      analytics.ledgerSummary.timeRollup.totalAllocatedHours
    );
    assert.equal(sumPlannedMin, analytics.schedule.stats.scheduledMinutes);
    assert.equal(analytics.savingsRatio, analytics.ledgerSummary.budgetRollup.savingsRate);
    assert.equal(analytics.unscheduledBacklog.length, analytics.schedule.unplaced.length);

    const review = analytics.weeklyReview;
    assert.equal(review.xpGained, review.habitXp + review.questXp);
    assert.ok(review.xpGained > 0);
    assert.ok(review.bestHabit && review.worstHabit);
    assert.ok(review.bestHabit.ratio >= review.worstHabit.ratio);
  }

  const sprintAnalytics = buildAnalytics(loadPresetSheet('deep-work-sprint'));
  assert.ok(
    sprintAnalytics.unscheduledBacklog.length >= 1,
    'deep-work-sprint should have at least one unscheduled backlog task'
  );
  assert.ok(
    sprintAnalytics.weeklyReview.overBudgetCategories.length >= 1,
    'deep-work-sprint should flag over-budget categories'
  );
  for (const item of sprintAnalytics.weeklyReview.overBudgetCategories) {
    assert.ok(item.spentUsd > item.budgetUsd);
    assert.equal(item.overByUsd, Number((item.spentUsd - item.budgetUsd).toFixed(2)));
  }

  const balancedAnalytics = buildAnalytics(loadPresetSheet('balanced-week'));
  assert.equal(balancedAnalytics.weeklyReview.overBudgetCategories.length, 0);
  assert.ok(balancedAnalytics.savingsRatio > 0.3);
});

test('12-week habit streak heatmap always produces 84 cells synced to current week', () => {
  for (const id of ['synthetic-week', 'deep-work-sprint', 'balanced-week']) {
    const sheet = loadPresetSheet(id);
    const analytics = buildAnalytics(sheet);
    const heatmap = analytics.habitHeatmap;

    assert.equal(heatmap.weeks, 12);
    assert.equal(heatmap.daysPerWeek, 7);
    assert.equal(heatmap.cellCount, 84);
    assert.equal(heatmap.cells.length, 84);

    for (const cell of heatmap.cells) {
      assert.ok(cell.level >= 0 && cell.level <= 4);
      assert.ok(cell.completed >= 0 && cell.completed <= cell.total);
    }

    const lastWeekCells = heatmap.cells.slice(-DAYS.length);
    for (let d = 0; d < DAYS.length; d += 1) {
      const day = DAYS[d];
      const expected = sheet.habits.reduce((acc, h) => acc + (h.completions[day] ? 1 : 0), 0);
      assert.equal(lastWeekCells[d].completed, expected);
    }
  }
});

test('sheet JSON export/import round-trip preserves state and rejects invalid payloads', async () => {
  const original = loadPresetSheet('deep-work-sprint');
  const serialized = serializeLifeSheet(original);
  const parsed = parseLifeSheet(serialized);
  assert.deepEqual(parsed, original);

  await withServer(async (baseUrl) => {
    const loadRes = await fetch(`${baseUrl}/api/preset/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetId: 'balanced-week' }),
    });
    assert.equal(loadRes.status, 200);
    const beforeExport = await loadRes.json();

    const exportRes = await fetch(`${baseUrl}/api/sheet/export`);
    assert.equal(exportRes.status, 200);
    const exportedText = await exportRes.text();

    await fetch(`${baseUrl}/api/preset/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetId: 'deep-work-sprint' }),
    });

    const importRes = await fetch(`${baseUrl}/api/sheet/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ json: exportedText }),
    });
    assert.equal(importRes.status, 200);
    const afterImport = await importRes.json();

    assert.deepEqual(afterImport.sheet, beforeExport.sheet);
    assert.equal(
      afterImport.analytics.habitHeatmap.cells.length,
      beforeExport.analytics.habitHeatmap.cells.length
    );
    assert.equal(
      afterImport.analytics.weeklyReview.xpGained,
      beforeExport.analytics.weeklyReview.xpGained
    );

    const invalidRes = await fetch(`${baseUrl}/api/sheet/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheet: {
          weekId: '2026-W50',
          profile: { name: 'Bad Sheet' },
          ledger: [
            {
              id: 'bad-tx',
              date: '2026-12-07',
              memo: 'Unbalanced',
              postings: [
                { account: 'Expenses:Food', unit: 'USD_CENTS', amount: 1500 },
                { account: 'Assets:Checking', unit: 'USD_CENTS', amount: -1000 },
              ],
            },
          ],
        },
      }),
    });
    assert.equal(invalidRes.status, 400);
  });
});
