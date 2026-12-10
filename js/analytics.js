import { rollupProgress } from './habits.js';
import { scheduleWeekGreedy } from './scheduler.js';
import { reconcileLedger } from './ledger.js';

/**
 * Aggregates habits/XP, greedy weekly schedule, and double-entry ledger reconciliation.
 */
export function buildAnalytics(sheet) {
  const progress = rollupProgress(sheet);
  const schedule = scheduleWeekGreedy({
    commitments: sheet.commitments,
    tasks: sheet.tasks,
  });
  const ledgerSummary = reconcileLedger(sheet.ledger);

  return {
    weekId: sheet.weekId,
    profile: sheet.profile,
    progress,
    schedule,
    ledgerSummary,
  };
}
