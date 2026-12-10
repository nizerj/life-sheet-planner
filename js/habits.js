import { ATTRIBUTES, DAYS } from './state.js';

/**
 * Computes character level from cumulative XP using a progressive curve.
 * Level 1 starts at 0 XP; each next level requires 100 * level XP.
 */
export function levelForXp(totalXp) {
  const xp = Math.max(0, Math.floor(totalXp));
  let level = 1;
  let remaining = xp;
  while (remaining >= level * 100) {
    remaining -= level * 100;
    level += 1;
  }
  return {
    level,
    xpIntoLevel: remaining,
    xpForNextLevel: level * 100,
    totalXp: xp,
  };
}

/**
 * Computes current trailing streak and longest streak across DAYS order.
 */
export function computeHabitStreak(habit) {
  const log = habit.completions ?? {};
  let currentStreak = 0;
  let longestStreak = 0;
  let running = 0;

  for (const day of DAYS) {
    if (log[day]) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
  }

  for (let i = DAYS.length - 1; i >= 0; i -= 1) {
    if (log[DAYS[i]]) {
      currentStreak += 1;
    } else if (currentStreak > 0) {
      break;
    }
  }

  return { currentStreak, longestStreak };
}

/**
 * Toggles a habit completion for a given day and returns updated habit state.
 */
export function toggleHabitDay(sheet, habitId, day) {
  if (!DAYS.includes(day)) {
    throw new Error(`Invalid day: ${day}`);
  }
  const habit = sheet.habits.find((h) => h.id === habitId);
  if (!habit) {
    throw new Error(`Habit not found: ${habitId}`);
  }
  habit.completions = habit.completions ?? {};
  habit.completions[day] = !habit.completions[day];
  return habit;
}

/**
 * Rolls up total attribute XP, habit consistency, and quest rewards.
 */
export function rollupProgress(sheet) {
  const xpByAttribute = {};
  for (const attr of ATTRIBUTES) {
    xpByAttribute[attr] = Number(sheet.attributes?.[attr] ?? 0);
  }

  let completedChecks = 0;
  let targetChecks = 0;
  const habitSummaries = [];

  for (const habit of sheet.habits) {
    const completions = habit.completions ?? {};
    const doneDays = DAYS.filter((d) => Boolean(completions[d])).length;
    const target = Number(habit.targetPerWeek ?? 5);
    const xpPerCheck = Number(habit.xpPerCheck ?? 25);
    const earnedXp = doneDays * xpPerCheck;

    if (Object.hasOwn(xpByAttribute, habit.attribute)) {
      xpByAttribute[habit.attribute] += earnedXp;
    }

    completedChecks += doneDays;
    targetChecks += target;
    habitSummaries.push({
      id: habit.id,
      title: habit.title,
      attribute: habit.attribute,
      doneDays,
      targetPerWeek: target,
      earnedXp,
      ...computeHabitStreak(habit),
    });
  }

  let completedQuests = 0;
  for (const quest of sheet.quests) {
    if (quest.completed) {
      completedQuests += 1;
      if (Object.hasOwn(xpByAttribute, quest.attribute)) {
        xpByAttribute[quest.attribute] += Number(quest.xpReward ?? 0);
      }
    }
  }

  const totalXp = Object.values(xpByAttribute).reduce((sum, val) => sum + val, 0);
  const attributeLevels = {};
  for (const attr of ATTRIBUTES) {
    attributeLevels[attr] = levelForXp(xpByAttribute[attr]);
  }

  return {
    overall: levelForXp(totalXp),
    attributeLevels,
    habitConsistency: targetChecks > 0 ? Number((completedChecks / targetChecks).toFixed(3)) : 1,
    completedChecks,
    targetChecks,
    completedQuests,
    totalQuests: sheet.quests.length,
    habitSummaries,
  };
}
