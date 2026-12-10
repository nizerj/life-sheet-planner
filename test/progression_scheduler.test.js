import test from 'node:test';
import assert from 'node:assert/strict';
import { createLifeSheet } from '../js/state.js';
import {
  getEnergyWindow,
  scheduleWeekGreedy,
  scoreEnergyWindow,
} from '../js/scheduler.js';
import {
  RPG_ATTRIBUTES,
  rollupProgress,
} from '../js/habits.js';
import { reconcileLedger } from '../js/ledger.js';
import { buildAnalytics } from '../js/analytics.js';
import { createAppServer } from '../js/server.js';

test('scheduler scores and places tasks by morning/afternoon/evening energy windows', () => {
  assert.equal(getEnergyWindow(480, 540), 'morning');
  assert.equal(getEnergyWindow(780, 840), 'afternoon');
  assert.equal(getEnergyWindow(1080, 1140), 'evening');

  assert.equal(scoreEnergyWindow(1080, 1140, { energyWindow: 'evening' }), 1);
  assert.equal(scoreEnergyWindow(780, 840, { energyWindow: 'evening' }), 0.4);
  assert.equal(scoreEnergyWindow(480, 540, { energyWindow: 'evening' }), 0.1);

  const result = scheduleWeekGreedy(
    {
      commitments: [],
      tasks: [
        {
          id: 't-am',
          title: 'Morning Modeling',
          category: 'Focus',
          durationMin: 60,
          priority: 4,
          energyWindow: 'morning',
          allowedDays: ['Mon'],
        },
        {
          id: 't-pm',
          title: 'Afternoon Design',
          category: 'Craft',
          durationMin: 60,
          priority: 3,
          energyWindow: 'afternoon',
          allowedDays: ['Mon'],
        },
        {
          id: 't-ev',
          title: 'Evening Reading',
          category: 'Mind',
          durationMin: 60,
          priority: 2,
          energyWindow: 'evening',
          allowedDays: ['Mon'],
        },
      ],
    },
    { dayStartMin: 420, dayEndMin: 1320, stepMin: 30, restBufferMin: 15 }
  );

  assert.equal(result.unplaced.length, 0);
  const mon = result.blocksByDay.Mon;
  const am = mon.find((b) => b.id === 't-am');
  const pm = mon.find((b) => b.id === 't-pm');
  const ev = mon.find((b) => b.id === 't-ev');

  assert.equal(am.startMin, 420);
  assert.equal(am.energyWindow, 'morning');
  assert.equal(pm.startMin, 720);
  assert.equal(pm.energyWindow, 'afternoon');
  assert.equal(ev.startMin, 1020);
  assert.equal(ev.energyWindow, 'evening');

  assert.equal(result.stats.quality.energyAlignmentScore, 1);
  assert.equal(result.stats.quality.compositeScore, 100);
  assert.deepEqual(result.stats.energyWindowBreakdown, {
    morning: 60,
    afternoon: 60,
    evening: 60,
  });
});

test('scheduler enforces configurable rest-buffer minutes between focus blocks and scores violations', () => {
  const tasks = [
    { id: 'f1', title: 'Compiler Core', category: 'Focus', durationMin: 60, priority: 5, allowedDays: ['Mon'] },
    { id: 'f2', title: 'Algorithm Proof', category: 'Focus', durationMin: 60, priority: 4, allowedDays: ['Mon'] },
    { id: 'c1', title: 'Craft Review', category: 'Craft', durationMin: 30, priority: 3, allowedDays: ['Mon'] },
  ];

  const buffered = scheduleWeekGreedy(
    { commitments: [], tasks },
    { dayStartMin: 420, dayEndMin: 720, stepMin: 30, restBufferMin: 30 }
  );

  const monBuffered = buffered.blocksByDay.Mon;
  const f1 = monBuffered.find((b) => b.id === 'f1');
  const c1 = monBuffered.find((b) => b.id === 'c1');
  const f2 = monBuffered.find((b) => b.id === 'f2');

  assert.equal(f1.startMin, 420);
  assert.equal(c1.startMin, 480); // Non-focus task can use the 30m break gap
  assert.equal(f2.startMin, 510); // Second focus block respects 30m rest buffer after f1 (480 + 30)
  assert.equal(buffered.stats.restBufferMin, 30);
  assert.equal(buffered.stats.restBufferViolations, 0);
  assert.equal(buffered.stats.quality.restBufferScore, 1);

  const unbuffered = scheduleWeekGreedy(
    { commitments: [], tasks },
    { dayStartMin: 420, dayEndMin: 720, stepMin: 30, restBufferMin: 0 }
  );
  const monUnbuffered = unbuffered.blocksByDay.Mon;
  assert.equal(monUnbuffered.find((b) => b.id === 'f2').startMin, 480);

  const violated = scheduleWeekGreedy(
    {
      commitments: [
        { id: 'fc1', title: 'Focus Session A', category: 'Focus', day: 'Tue', startMin: 420, endMin: 480 },
        { id: 'fc2', title: 'Focus Session B', category: 'Focus', day: 'Tue', startMin: 480, endMin: 540 },
      ],
      tasks: [],
    },
    { restBufferMin: 15 }
  );
  assert.equal(violated.stats.restBufferViolations, 1);
  assert.equal(violated.stats.quality.restBufferScore, 0);
  assert.ok(violated.stats.quality.compositeScore < 100);
});

test('habits module evaluates 6-attribute RPG progression, milestone quests, and deterministic achievements', () => {
  assert.deepEqual(RPG_ATTRIBUTES, ['Focus', 'Vitality', 'Craft', 'Finance', 'Social', 'Mind']);

  const sheet = createLifeSheet({
    attributes: {
      Focus: 100,
      Vitality: 50,
      Craft: 200,
      Finance: 80,
      Social: 60,
      Mind: 40,
    },
    habits: [
      {
        id: 'h-focus',
        title: 'Deep Focus Block',
        attribute: 'Focus',
        targetPerWeek: 4,
        xpPerCheck: 25,
        completions: { Mon: true, Tue: true, Wed: true, Thu: true },
      },
      {
        id: 'h-social',
        title: 'Peer Pairing Session',
        attribute: 'Social',
        targetPerWeek: 2,
        xpPerCheck: 25,
        completions: { Fri: true, Sat: true },
      },
      {
        id: 'h-mind',
        title: 'Evening Reflection Journal',
        attribute: 'Mind',
        targetPerWeek: 2,
        xpPerCheck: 25,
        completions: { Sun: true },
      },
    ],
    quests: [
      {
        id: 'q-finance-milestone',
        title: 'Quarterly Budget Audit',
        attribute: 'Finance',
        kind: 'milestone',
        xpReward: 70,
        criteria: { type: 'attribute_xp', attribute: 'Finance', target: 80 },
        completed: false,
      },
    ],
  });

  const progressA = rollupProgress(sheet);
  const progressB = rollupProgress(structuredClone(sheet));

  assert.equal(progressA.attributeLevels.Focus.totalXp, 200);
  assert.equal(progressA.attributeLevels.Focus.level, 2);
  assert.equal(progressA.attributeLevels.Vitality.totalXp, 50);
  assert.equal(progressA.attributeLevels.Craft.totalXp, 200);
  assert.equal(progressA.attributeLevels.Finance.totalXp, 150);
  assert.equal(progressA.attributeLevels.Social.totalXp, 110);
  assert.equal(progressA.attributeLevels.Mind.totalXp, 65);

  assert.equal(progressA.overall.totalXp, 775);
  assert.equal(progressA.overall.level, 4);
  assert.equal(progressA.completedQuests, 1);
  assert.equal(progressA.habitConsistency, 0.875);

  const customMilestone = progressA.milestoneQuests.find((m) => m.id === 'q-finance-milestone');
  const polymathMilestone = progressA.milestoneQuests.find((m) => m.id === 'ms-polymath-path');
  assert.equal(customMilestone.completed, true);
  assert.equal(polymathMilestone.completed, true);

  const unlockedIds = progressA.achievements.unlocked.map((a) => a.id);
  assert.ok(unlockedIds.includes('first-check'));
  assert.ok(unlockedIds.includes('streak-3'));
  assert.ok(unlockedIds.includes('consistency-80'));
  assert.ok(unlockedIds.includes('quest-starter'));
  assert.ok(unlockedIds.includes('level-3'));
  assert.ok(unlockedIds.includes('sixfold-path'));

  assert.deepEqual(progressA.achievements, progressB.achievements);
  assert.deepEqual(progressA.milestoneQuests, progressB.milestoneQuests);
});

test('ledger computes separated Time (hours) and Budget (USD) rollups and exposes enriched analytics via server', async () => {
  const ledgerSummary = reconcileLedger([
    {
      id: 'tx-inc',
      postings: [
        { account: 'Assets:Checking', unit: 'USD_CENTS', amount: 200000 },
        { account: 'Income:Salary', unit: 'USD_CENTS', amount: -200000 },
      ],
    },
    {
      id: 'tx-exp1',
      postings: [
        { account: 'Expenses:Housing', unit: 'USD_CENTS', amount: 75000 },
        { account: 'Assets:Checking', unit: 'USD_CENTS', amount: -75000 },
      ],
    },
    {
      id: 'tx-exp2',
      postings: [
        { account: 'Expenses:Food', unit: 'USD_CENTS', amount: 25000 },
        { account: 'Assets:Checking', unit: 'USD_CENTS', amount: -25000 },
      ],
    },
    {
      id: 'tx-sav',
      postings: [
        { account: 'Savings:Reserve', unit: 'USD_CENTS', amount: 40000 },
        { account: 'Assets:Checking', unit: 'USD_CENTS', amount: -40000 },
      ],
    },
    {
      id: 'tx-time1',
      postings: [
        { account: 'Time:Focus', unit: 'MINUTES', amount: 450 },
        { account: 'Time:Unallocated', unit: 'MINUTES', amount: -450 },
      ],
    },
    {
      id: 'tx-time2',
      postings: [
        { account: 'Time:Craft', unit: 'MINUTES', amount: 150 },
        { account: 'Time:Unallocated', unit: 'MINUTES', amount: -150 },
      ],
    },
  ]);

  assert.equal(ledgerSummary.balanced, true);
  assert.equal(ledgerSummary.timeRollup.unit, 'HOURS');
  assert.deepEqual(ledgerSummary.timeRollup.byCategoryHours, { Focus: 7.5, Craft: 2.5 });
  assert.equal(ledgerSummary.timeRollup.totalAllocatedHours, 10);
  assert.equal(ledgerSummary.timeRollup.poolHours, -10);

  assert.equal(ledgerSummary.budgetRollup.unit, 'USD');
  assert.equal(ledgerSummary.budgetRollup.incomeUsd, 2000);
  assert.equal(ledgerSummary.budgetRollup.expenseUsd, 1000);
  assert.equal(ledgerSummary.budgetRollup.netBalanceUsd, 1000);
  assert.equal(ledgerSummary.budgetRollup.savingsUsd, 1000);
  assert.equal(ledgerSummary.budgetRollup.dedicatedSavingsUsd, 400);
  assert.equal(ledgerSummary.budgetRollup.savingsRate, 0.5);
  assert.deepEqual(ledgerSummary.budgetRollup.byCategoryUsd, { Housing: 750, Food: 250 });

  const sheet = createLifeSheet({
    attributes: { Focus: 120, Vitality: 80, Craft: 150, Finance: 60, Social: 40, Mind: 90 },
    ledger: [
      {
        id: 'tx-1',
        postings: [
          { account: 'Assets:Checking', unit: 'USD_CENTS', amount: 100000 },
          { account: 'Income:Stipend', unit: 'USD_CENTS', amount: -100000 },
        ],
      },
      {
        id: 'tx-2',
        postings: [
          { account: 'Expenses:Learning', unit: 'USD_CENTS', amount: 25000 },
          { account: 'Assets:Checking', unit: 'USD_CENTS', amount: -25000 },
        ],
      },
      {
        id: 'tx-3',
        postings: [
          { account: 'Time:Focus', unit: 'MINUTES', amount: 300 },
          { account: 'Time:Unallocated', unit: 'MINUTES', amount: -300 },
        ],
      },
    ],
  });

  const analytics = buildAnalytics(sheet, { scheduler: { restBufferMin: 20 } });
  assert.equal(analytics.summary.restBufferMin, 20);
  assert.equal(analytics.summary.timeAllocatedHours, 5);
  assert.equal(analytics.summary.netBalanceUsd, 750);
  assert.equal(analytics.summary.savingsRate, 0.75);

  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const analyticsRes = await fetch(`${baseUrl}/api/analytics?restBufferMin=30`);
    assert.equal(analyticsRes.status, 200);
    const analyticsPayload = await analyticsRes.json();
    assert.equal(analyticsPayload.schedule.stats.restBufferMin, 30);
    assert.equal(analyticsPayload.progress.attributes.length, 6);
    assert.equal(analyticsPayload.ledgerSummary.timeRollup.unit, 'HOURS');
    assert.equal(analyticsPayload.ledgerSummary.budgetRollup.unit, 'USD');

    const configRes = await fetch(`${baseUrl}/api/scheduler/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restBufferMin: 45 }),
    });
    assert.equal(configRes.status, 200);
    const configPayload = await configRes.json();
    assert.equal(configPayload.analytics.schedule.stats.restBufferMin, 45);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
