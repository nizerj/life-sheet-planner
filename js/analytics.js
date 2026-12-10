import { ATTRIBUTES, DAYS, LEGACY_ATTRIBUTE_MAP } from './state.js';
import { rollupProgress } from './habits.js';
import { scheduleWeekGreedy } from './scheduler.js';
import { reconcileLedger } from './ledger.js';

export const DEFAULT_BUDGET_TARGETS = Object.freeze({
  Food: 80,
  Learning: 40,
  Tools: 50,
  Wellness: 60,
  Social: 70,
  Transit: 30,
});

function normalizeCategory(category) {
  const raw = String(category ?? '').trim();
  if (!raw) return 'Focus';
  return LEGACY_ATTRIBUTE_MAP[raw] ?? raw;
}

function round2(value) {
  return Number(Number(value).toFixed(2));
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildCategoryHoursComparison(schedule, ledgerSummary) {
  const plannedMinByCat = {};
  const placedBlocks = Object.values(schedule.blocksByDay ?? {}).flat();
  for (const block of placedBlocks) {
    const cat = normalizeCategory(block.category);
    const dur = Math.max(0, Number(block.endMin ?? 0) - Number(block.startMin ?? 0));
    plannedMinByCat[cat] = (plannedMinByCat[cat] ?? 0) + dur;
  }

  const loggedMinByCat = {};
  for (const [rawCat, info] of Object.entries(ledgerSummary.timeRollup?.categories ?? {})) {
    const cat = normalizeCategory(rawCat);
    loggedMinByCat[cat] = (loggedMinByCat[cat] ?? 0) + Number(info?.minutes ?? 0);
  }

  const orderedCategories = [];
  const seen = new Set();
  for (const attr of ATTRIBUTES) {
    if ((plannedMinByCat[attr] ?? 0) > 0 || (loggedMinByCat[attr] ?? 0) > 0) {
      orderedCategories.push(attr);
      seen.add(attr);
    }
  }
  for (const cat of [...Object.keys(plannedMinByCat), ...Object.keys(loggedMinByCat)]) {
    if (!seen.has(cat)) {
      orderedCategories.push(cat);
      seen.add(cat);
    }
  }

  let totalPlannedMinutes = 0;
  let totalLoggedMinutes = 0;

  const categories = orderedCategories.map((category) => {
    const plannedMinutes = plannedMinByCat[category] ?? 0;
    const loggedMinutes = loggedMinByCat[category] ?? 0;
    totalPlannedMinutes += plannedMinutes;
    totalLoggedMinutes += loggedMinutes;
    const plannedHours = round2(plannedMinutes / 60);
    const loggedHours = round2(loggedMinutes / 60);
    return {
      category,
      plannedMinutes,
      plannedHours,
      loggedMinutes,
      loggedHours,
      deltaHours: round2(loggedHours - plannedHours),
    };
  });

  return {
    categories,
    totalPlannedMinutes,
    totalPlannedHours: round2(totalPlannedMinutes / 60),
    totalLoggedMinutes,
    totalLoggedHours: round2(totalLoggedMinutes / 60),
  };
}

export function buildHabitHeatmap(sheet, weeks = 12) {
  const daysPerWeek = DAYS.length;
  const totalCells = weeks * daysPerWeek;
  const habits = Array.isArray(sheet.habits) ? sheet.habits : [];
  const totalHabits = habits.length;
  const history = Array.isArray(sheet.habitHistory) ? sheet.habitHistory : null;

  const currentDayCounts = DAYS.map((day) =>
    habits.reduce((acc, h) => acc + (h.completions?.[day] ? 1 : 0), 0)
  );
  const currentTotalChecks = currentDayCounts.reduce((a, b) => a + b, 0);
  const baseRate = totalHabits > 0 ? currentTotalChecks / (totalHabits * daysPerWeek) : 0;
  const seedBase = `${sheet.weekId ?? '2026-W50'}:${sheet.profile?.name ?? 'user'}`;

  const cells = [];
  for (let w = 0; w < weeks; w += 1) {
    for (let d = 0; d < daysPerWeek; d += 1) {
      const index = w * daysPerWeek + d;
      const day = DAYS[d];
      let completed = 0;
      let total = totalHabits;

      if (w === weeks - 1) {
        completed = currentDayCounts[d];
      } else if (history && history[index] !== undefined) {
        const entry = history[index];
        if (typeof entry === 'number') {
          completed = Math.max(0, Math.min(totalHabits, Math.round(entry)));
        } else if (entry && typeof entry === 'object') {
          total = Math.max(0, Math.round(Number(entry.total ?? totalHabits)));
          completed = Math.max(0, Math.min(total, Math.round(Number(entry.completed ?? 0))));
        }
      } else if (totalHabits > 0) {
        const weekendAdj = d >= 5 ? -0.14 : 0.05;
        const rampAdj = ((w / Math.max(1, weeks - 1)) - 0.5) * 0.14;
        const prob = Math.max(0.08, Math.min(0.95, baseRate + weekendAdj + rampAdj));
        let hits = 0;
        for (let hi = 0; hi < totalHabits; hi += 1) {
          const hVal = hashSeed(`${seedBase}:${w}:${d}:${hi}`) / 0xffffffff;
          if (hVal < prob) hits += 1;
        }
        completed = hits;
      }

      const ratio = total > 0 ? Number((completed / total).toFixed(4)) : 0;
      let level = 0;
      if (completed > 0) {
        if (ratio >= 0.999) level = 4;
        else if (ratio >= 0.67) level = 3;
        else if (ratio >= 0.34) level = 2;
        else level = 1;
      }

      cells.push({
        index,
        weekIndex: w,
        dayIndex: d,
        day,
        weekLabel: w === weeks - 1 ? 'This Wk' : `W-${weeks - 1 - w}`,
        completed,
        total,
        ratio,
        level,
      });
    }
  }

  let activeDays = 0;
  let longestStreak = 0;
  let run = 0;
  for (const cell of cells) {
    if (cell.completed > 0) {
      activeDays += 1;
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 0;
    }
  }

  let currentStreak = 0;
  for (let i = cells.length - 1; i >= 0; i -= 1) {
    if (cells[i].completed > 0) currentStreak += 1;
    else break;
  }

  return {
    weeks,
    daysPerWeek,
    cellCount: totalCells,
    cells,
    activeDays,
    currentStreak,
    longestStreak,
  };
}

export function buildWeeklyReview(sheet, progress, ledgerSummary) {
  const habits = Array.isArray(sheet.habits) ? sheet.habits : [];
  const quests = Array.isArray(sheet.quests) ? sheet.quests : [];

  let habitXp = 0;
  for (const habit of habits) {
    const done = DAYS.reduce((acc, d) => acc + (habit.completions?.[d] ? 1 : 0), 0);
    habitXp += done * Number(habit.xpPerCheck ?? 0);
  }

  const completedQuestsList = quests
    .filter((q) => Boolean(q.completed))
    .map((q) => ({
      id: q.id,
      title: q.title,
      attribute: normalizeCategory(q.attribute),
      xpReward: Number(q.xpReward ?? 0),
    }));
  const questXp = completedQuestsList.reduce((acc, q) => acc + q.xpReward, 0);
  const xpGained = habitXp + questXp;

  const habitSummaries = (progress.habitSummaries ?? []).map((h) => ({
    ...h,
    ratio: h.targetPerWeek > 0 ? Number((h.doneDays / h.targetPerWeek).toFixed(4)) : 0,
  }));
  let bestHabit = null;
  let worstHabit = null;
  if (habitSummaries.length > 0) {
    const sorted = [...habitSummaries].sort((a, b) => {
      if (b.ratio !== a.ratio) return b.ratio - a.ratio;
      if (b.doneDays !== a.doneDays) return b.doneDays - a.doneDays;
      return b.longestStreak - a.longestStreak;
    });
    bestHabit = {
      id: sorted[0].id,
      title: sorted[0].title,
      attribute: sorted[0].attribute,
      doneDays: sorted[0].doneDays,
      targetPerWeek: sorted[0].targetPerWeek,
      ratio: sorted[0].ratio,
      longestStreak: sorted[0].longestStreak,
    };
    const last = sorted[sorted.length - 1];
    worstHabit = {
      id: last.id,
      title: last.title,
      attribute: last.attribute,
      doneDays: last.doneDays,
      targetPerWeek: last.targetPerWeek,
      ratio: last.ratio,
      longestStreak: last.longestStreak,
    };
  }

  const budgetTargets = {
    ...DEFAULT_BUDGET_TARGETS,
    ...(sheet.budgetTargets && typeof sheet.budgetTargets === 'object' ? sheet.budgetTargets : {}),
  };
  const overBudgetCategories = [];
  for (const [category, spentUsd] of Object.entries(ledgerSummary.budgetRollup?.byCategoryUsd ?? {})) {
    const limit = budgetTargets[category];
    if (typeof limit === 'number' && Number.isFinite(limit) && spentUsd > limit) {
      overBudgetCategories.push({
        category,
        spentUsd: round2(spentUsd),
        budgetUsd: round2(limit),
        overByUsd: round2(spentUsd - limit),
      });
    }
  }
  overBudgetCategories.sort((a, b) => b.overByUsd - a.overByUsd);

  return {
    xpGained,
    habitXp,
    questXp,
    questsCompleted: completedQuestsList.length,
    totalQuests: quests.length,
    completedQuests: completedQuestsList,
    bestHabit,
    worstHabit,
    overBudgetCategories,
    budgetTargets,
  };
}

/**
 * Aggregates 6-attribute RPG progression, energy-aware weekly schedule,
 * dual time/budget ledger reconciliation, 12-week habit heatmap, and weekly review.
 */
export function buildAnalytics(sheet, options = {}) {
  const progress = rollupProgress(sheet);
  const schedulerOptions = options.scheduler ?? sheet.schedulerOptions ?? {};
  const schedule = scheduleWeekGreedy(
    {
      commitments: sheet.commitments,
      tasks: sheet.tasks,
    },
    schedulerOptions
  );
  const ledgerSummary = reconcileLedger(sheet.ledger);
  const categoryHours = buildCategoryHoursComparison(schedule, ledgerSummary);
  const habitHeatmap = buildHabitHeatmap(sheet, 12);
  const weeklyReview = buildWeeklyReview(sheet, progress, ledgerSummary);
  const savingsRatio = ledgerSummary.budgetRollup.savingsRate;
  const unscheduledBacklog = schedule.unplaced ?? [];

  return {
    weekId: sheet.weekId,
    profile: sheet.profile,
    progress,
    schedule,
    ledgerSummary,
    categoryHours,
    habitHeatmap,
    savingsRatio,
    unscheduledBacklog,
    weeklyReview,
    summary: {
      overallLevel: progress.overall.level,
      totalXp: progress.overall.totalXp,
      xpGainedThisWeek: weeklyReview.xpGained,
      habitConsistency: progress.habitConsistency,
      unlockedAchievements: progress.achievements.unlockedCount,
      totalAchievements: progress.achievements.totalAchievements,
      completedMilestones: progress.milestoneQuests.filter((m) => m.completed).length,
      totalMilestones: progress.milestoneQuests.length,
      scheduleQualityScore: schedule.stats.quality.compositeScore,
      scheduledHours: Number((schedule.stats.scheduledMinutes / 60).toFixed(2)),
      restBufferMin: schedule.stats.restBufferMin,
      timeAllocatedHours: ledgerSummary.timeRollup.totalAllocatedHours,
      netBalanceUsd: ledgerSummary.budgetRollup.netBalanceUsd,
      savingsUsd: ledgerSummary.budgetRollup.savingsUsd,
      savingsRate: savingsRatio,
      savingsRatio,
      unscheduledCount: unscheduledBacklog.length,
      overBudgetCount: weeklyReview.overBudgetCategories.length,
    },
  };
}
