import { DAYS } from './state.js';

export const DEFAULT_DAY_START_MIN = 7 * 60; // 07:00
export const DEFAULT_DAY_END_MIN = 22 * 60; // 22:00
export const DEFAULT_REST_BUFFER_MIN = 15;
export const DEFAULT_FOCUS_CATEGORIES = Object.freeze(['Focus']);

export const ENERGY_WINDOWS = Object.freeze({
  morning: Object.freeze({ name: 'morning', startMin: 7 * 60, endMin: 12 * 60, order: 0 }),
  afternoon: Object.freeze({ name: 'afternoon', startMin: 12 * 60, endMin: 17 * 60, order: 1 }),
  evening: Object.freeze({ name: 'evening', startMin: 17 * 60, endMin: 22 * 60, order: 2 }),
});

export const DEFAULT_ENERGY_PROFILE = Object.freeze({
  morning: 1.0,
  afternoon: 0.75,
  evening: 0.5,
});

export function minutesToTime(minutes) {
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Computes fractional overlap of [startMin, endMin] across morning/afternoon/evening partitions.
 */
export function computeWindowShares(startMin, endMin) {
  const duration = Math.max(1, endMin - startMin);
  const morningMin = Math.max(0, Math.min(endMin, 12 * 60) - Math.max(startMin, 0));
  const afternoonMin = Math.max(0, Math.min(endMin, 17 * 60) - Math.max(startMin, 12 * 60));
  const eveningMin = Math.max(0, Math.min(endMin, 24 * 60) - Math.max(startMin, 17 * 60));

  return {
    morning: morningMin / duration,
    afternoon: afternoonMin / duration,
    evening: eveningMin / duration,
  };
}

/**
 * Returns the dominant energy window ('morning' | 'afternoon' | 'evening') for a time span.
 */
export function getEnergyWindow(startMin, endMin) {
  const shares = computeWindowShares(startMin, endMin);
  let bestWindow = 'morning';
  let bestShare = -1;
  for (const windowName of ['morning', 'afternoon', 'evening']) {
    if (shares[windowName] > bestShare) {
      bestShare = shares[windowName];
      bestWindow = windowName;
    }
  }
  return bestWindow;
}

/**
 * Scores how well a candidate time slot aligns with a task's energy-window preference
 * or the default morning/afternoon/evening energy profile. Returns a value in [0, 1].
 */
export function scoreEnergyWindow(startMin, endMin, task = {}, energyProfile = DEFAULT_ENERGY_PROFILE) {
  const shares = computeWindowShares(startMin, endMin);
  const preferred = task.energyWindow ?? task.preferredWindow ?? null;

  if (preferred && Object.hasOwn(ENERGY_WINDOWS, preferred)) {
    const preferredOrder = ENERGY_WINDOWS[preferred].order;
    let score = 0;
    for (const windowName of ['morning', 'afternoon', 'evening']) {
      const distance = Math.abs(ENERGY_WINDOWS[windowName].order - preferredOrder);
      const weight = distance === 0 ? 1.0 : distance === 1 ? 0.4 : 0.1;
      score += shares[windowName] * weight;
    }
    return Number(Math.min(1, Math.max(0, score)).toFixed(4));
  }

  let profileScore = 0;
  for (const windowName of ['morning', 'afternoon', 'evening']) {
    const level = Number(energyProfile?.[windowName] ?? DEFAULT_ENERGY_PROFILE[windowName]);
    profileScore += shares[windowName] * level;
  }
  return Number(Math.min(1, Math.max(0, profileScore)).toFixed(4));
}

export function isFocusBlock(item, focusCategories = DEFAULT_FOCUS_CATEGORIES) {
  return Boolean(item?.isFocus || item?.focus || focusCategories.includes(item?.category));
}

function hasSlotConflict(start, end, existingBlocks, task, { restBufferMin, focusCategories }) {
  const taskIsFocus = isFocusBlock(task, focusCategories);
  for (const block of existingBlocks) {
    if (overlaps(start, end, block.startMin, block.endMin)) {
      return true;
    }
    if (restBufferMin > 0 && taskIsFocus && isFocusBlock(block, focusCategories)) {
      if (overlaps(start - restBufferMin, end + restBufferMin, block.startMin, block.endMin)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Computes a composite schedule-quality breakdown (0..100) from placed blocks and unplaced tasks.
 */
export function scoreScheduleQuality(
  blocksByDay,
  {
    tasks = [],
    unplaced = [],
    restBufferMin = DEFAULT_REST_BUFFER_MIN,
    focusCategories = DEFAULT_FOCUS_CATEGORIES,
    energyProfile = DEFAULT_ENERGY_PROFILE,
    maxHealthyDayMin = 480,
  } = {}
) {
  const totalWeight = tasks.reduce((sum, t) => sum + (t.priority ?? 1), 0);
  const unplacedWeight = unplaced.reduce((sum, t) => sum + (t.priority ?? 1), 0);
  const completionScore = totalWeight > 0 ? Math.max(0, (totalWeight - unplacedWeight) / totalWeight) : 1;

  const flexibleBlocks = [];
  let focusBlockCount = 0;
  let focusGapPairs = 0;
  let restBufferViolations = 0;
  let totalDayHealth = 0;

  for (const day of DAYS) {
    const dayBlocks = [...(blocksByDay[day] ?? [])].sort((a, b) => a.startMin - b.startMin);
    let dayMinutes = 0;
    const focusBlocks = [];

    for (const block of dayBlocks) {
      dayMinutes += block.endMin - block.startMin;
      if (!block.fixed) {
        flexibleBlocks.push(block);
      }
      if (isFocusBlock(block, focusCategories)) {
        focusBlocks.push(block);
      }
    }

    focusBlockCount += focusBlocks.length;
    for (let i = 1; i < focusBlocks.length; i += 1) {
      focusGapPairs += 1;
      const gap = focusBlocks[i].startMin - focusBlocks[i - 1].endMin;
      if (gap < restBufferMin) {
        restBufferViolations += 1;
      }
    }

    const dayHealth =
      dayMinutes <= maxHealthyDayMin
        ? 1
        : Math.max(0, 1 - (dayMinutes - maxHealthyDayMin) / 240);
    totalDayHealth += dayHealth;
  }

  const energyAlignmentScore =
    flexibleBlocks.length > 0
      ? flexibleBlocks.reduce(
          (sum, b) => sum + (b.energyScore ?? scoreEnergyWindow(b.startMin, b.endMin, b, energyProfile)),
          0
        ) / flexibleBlocks.length
      : 1;

  const restBufferScore =
    focusGapPairs > 0 ? (focusGapPairs - restBufferViolations) / focusGapPairs : 1;

  const balanceScore = totalDayHealth / DAYS.length;

  const compositeScore = Math.round(
    (0.4 * completionScore + 0.3 * energyAlignmentScore + 0.2 * restBufferScore + 0.1 * balanceScore) * 100
  );

  return {
    compositeScore,
    completionScore: Number(completionScore.toFixed(3)),
    energyAlignmentScore: Number(energyAlignmentScore.toFixed(3)),
    restBufferScore: Number(restBufferScore.toFixed(3)),
    balanceScore: Number(balanceScore.toFixed(3)),
    focusBlockCount,
    focusGapPairs,
    restBufferViolations,
  };
}

/**
 * Energy-aware weekly block scheduler with configurable rest buffers between focus blocks.
 * Places fixed commitments first, then sorts flexible tasks by priority desc / duration desc
 * and picks the highest energy-window scored conflict-free slot across allowed days.
 */
export function scheduleWeekGreedy(
  { commitments = [], tasks = [] },
  {
    dayStartMin = DEFAULT_DAY_START_MIN,
    dayEndMin = DEFAULT_DAY_END_MIN,
    stepMin = 30,
    restBufferMin = DEFAULT_REST_BUFFER_MIN,
    focusCategories = DEFAULT_FOCUS_CATEGORIES,
    energyProfile = DEFAULT_ENERGY_PROFILE,
    maxHealthyDayMin = 480,
  } = {}
) {
  const safeRestBufferMin = Math.max(0, Number(restBufferMin ?? DEFAULT_REST_BUFFER_MIN));
  const blocksByDay = {};
  for (const day of DAYS) {
    blocksByDay[day] = [];
  }

  for (const item of commitments) {
    if (!DAYS.includes(item.day)) {
      throw new Error(`Invalid commitment day: ${item.day}`);
    }
    const category = item.category ?? 'Commitment';
    blocksByDay[item.day].push({
      id: item.id,
      title: item.title,
      category,
      day: item.day,
      startMin: item.startMin,
      endMin: item.endMin,
      fixed: true,
      isFocus: isFocusBlock({ ...item, category }, focusCategories),
      energyWindow: getEnergyWindow(item.startMin, item.endMin),
    });
  }

  for (const day of DAYS) {
    blocksByDay[day].sort((a, b) => a.startMin - b.startMin);
  }

  const orderedTasks = [...tasks].sort((a, b) => {
    const prioDiff = (b.priority ?? 1) - (a.priority ?? 1);
    if (prioDiff !== 0) return prioDiff;
    return (b.durationMin ?? 60) - (a.durationMin ?? 60);
  });

  const unplaced = [];

  for (const task of orderedTasks) {
    const duration = Number(task.durationMin ?? 60);
    const allowedDays =
      Array.isArray(task.allowedDays) && task.allowedDays.length > 0
        ? task.allowedDays.filter((d) => DAYS.includes(d))
        : DAYS;
    const minStart = Math.max(dayStartMin, task.earliestMin ?? dayStartMin);
    const maxEnd = Math.min(dayEndMin, task.latestMin ?? dayEndMin);
    const category = task.category ?? 'Task';
    const taskIsFocus = isFocusBlock({ ...task, category }, focusCategories);

    let bestCandidate = null;

    for (const day of allowedDays) {
      const existing = blocksByDay[day];
      for (let start = minStart; start + duration <= maxEnd; start += stepMin) {
        const end = start + duration;
        if (
          hasSlotConflict(start, end, existing, { ...task, category }, {
            restBufferMin: safeRestBufferMin,
            focusCategories,
          })
        ) {
          continue;
        }
        const energyScore = scoreEnergyWindow(start, end, task, energyProfile);
        if (!bestCandidate || energyScore > bestCandidate.energyScore) {
          bestCandidate = { day, start, end, energyScore };
          if (energyScore >= 1) break;
        }
      }
      if (bestCandidate && bestCandidate.energyScore >= 1) break;
    }

    if (bestCandidate) {
      blocksByDay[bestCandidate.day].push({
        id: task.id,
        title: task.title,
        category,
        day: bestCandidate.day,
        startMin: bestCandidate.start,
        endMin: bestCandidate.end,
        fixed: false,
        priority: task.priority ?? 1,
        isFocus: taskIsFocus,
        preferredWindow: task.energyWindow ?? task.preferredWindow ?? null,
        energyWindow: getEnergyWindow(bestCandidate.start, bestCandidate.end),
        energyScore: bestCandidate.energyScore,
      });
      blocksByDay[bestCandidate.day].sort((a, b) => a.startMin - b.startMin);
    } else {
      unplaced.push(task);
    }
  }

  let scheduledMinutes = 0;
  let fixedMinutes = 0;
  let flexibleMinutes = 0;
  const windowMinutes = { morning: 0, afternoon: 0, evening: 0 };

  for (const day of DAYS) {
    for (const block of blocksByDay[day]) {
      const dur = block.endMin - block.startMin;
      scheduledMinutes += dur;
      if (block.fixed) fixedMinutes += dur;
      else flexibleMinutes += dur;

      const shares = computeWindowShares(block.startMin, block.endMin);
      windowMinutes.morning += dur * shares.morning;
      windowMinutes.afternoon += dur * shares.afternoon;
      windowMinutes.evening += dur * shares.evening;
    }
  }

  const totalWindowMinutes = DAYS.length * (dayEndMin - dayStartMin);
  const quality = scoreScheduleQuality(blocksByDay, {
    tasks,
    unplaced,
    restBufferMin: safeRestBufferMin,
    focusCategories,
    energyProfile,
    maxHealthyDayMin,
  });

  return {
    blocksByDay,
    unplaced,
    stats: {
      scheduledMinutes,
      fixedMinutes,
      flexibleMinutes,
      totalWindowMinutes,
      utilization: Number((scheduledMinutes / totalWindowMinutes).toFixed(3)),
      restBufferMin: safeRestBufferMin,
      focusBlockCount: quality.focusBlockCount,
      restBufferViolations: quality.restBufferViolations,
      energyWindowBreakdown: {
        morning: Math.round(windowMinutes.morning),
        afternoon: Math.round(windowMinutes.afternoon),
        evening: Math.round(windowMinutes.evening),
      },
      quality,
    },
  };
}
