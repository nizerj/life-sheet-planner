import { rollupProgress } from './habits.js';
import { scheduleWeekGreedy } from './scheduler.js';
import { reconcileLedger } from './ledger.js';

/**
 * Aggregates 6-attribute RPG progression, energy-aware weekly schedule,
 * and dual time/budget ledger reconciliation with high-level summary metrics.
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

  return {
    weekId: sheet.weekId,
    profile: sheet.profile,
    progress,
    schedule,
    ledgerSummary,
    summary: {
      overallLevel: progress.overall.level,
      totalXp: progress.overall.totalXp,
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
      savingsRate: ledgerSummary.budgetRollup.savingsRate,
    },
  };
}
