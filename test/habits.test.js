import test from 'node:test';
import assert from 'node:assert/strict';
import { createLifeSheet } from '../js/state.js';
import { computeHabitStreak, levelForXp, rollupProgress, toggleHabitDay } from '../js/habits.js';

test('levelForXp follows progressive 100 * level thresholds', () => {
  assert.deepEqual(levelForXp(0), { level: 1, xpIntoLevel: 0, xpForNextLevel: 100, totalXp: 0 });
  assert.deepEqual(levelForXp(100), { level: 2, xpIntoLevel: 0, xpForNextLevel: 200, totalXp: 100 });
  assert.deepEqual(levelForXp(350), { level: 3, xpIntoLevel: 50, xpForNextLevel: 300, totalXp: 350 });
});

test('computeHabitStreak calculates trailing and longest streaks', () => {
  const streak = computeHabitStreak({
    completions: { Mon: true, Tue: true, Wed: true, Thu: false, Fri: true, Sat: true, Sun: false },
  });
  assert.equal(streak.longestStreak, 3);
  assert.equal(streak.currentStreak, 2);
});

test('rollupProgress and toggleHabitDay update attribute XP and consistency', () => {
  const sheet = createLifeSheet({
    attributes: { Focus: 50, Craft: 0, Vitality: 0, Stewardship: 0 },
    habits: [
      {
        id: 'h1',
        title: 'Focus Sprint',
        attribute: 'Focus',
        targetPerWeek: 4,
        xpPerCheck: 25,
        completions: { Mon: true, Tue: true },
      },
    ],
    quests: [{ id: 'q1', title: 'Ship v0', attribute: 'Craft', xpReward: 150, completed: true }],
  });

  const before = rollupProgress(sheet);
  assert.equal(before.attributeLevels.Focus.totalXp, 100);
  assert.equal(before.attributeLevels.Craft.totalXp, 150);
  assert.equal(before.habitConsistency, 0.5);

  toggleHabitDay(sheet, 'h1', 'Wed');
  const after = rollupProgress(sheet);
  assert.equal(after.attributeLevels.Focus.totalXp, 125);
  assert.equal(after.habitConsistency, 0.75);
});
