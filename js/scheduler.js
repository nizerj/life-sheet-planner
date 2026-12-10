import { DAYS } from './state.js';

export const DEFAULT_DAY_START_MIN = 7 * 60; // 07:00
export const DEFAULT_DAY_END_MIN = 22 * 60; // 22:00

export function minutesToTime(minutes) {
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Naive v0 greedy first-fit weekly block placer.
 * Places fixed commitments first, then sorts flexible tasks by priority desc / duration desc
 * and places each into the earliest conflict-free slot across allowed days.
 */
export function scheduleWeekGreedy(
  { commitments = [], tasks = [] },
  { dayStartMin = DEFAULT_DAY_START_MIN, dayEndMin = DEFAULT_DAY_END_MIN, stepMin = 30 } = {}
) {
  const blocksByDay = {};
  for (const day of DAYS) {
    blocksByDay[day] = [];
  }

  for (const item of commitments) {
    if (!DAYS.includes(item.day)) {
      throw new Error(`Invalid commitment day: ${item.day}`);
    }
    blocksByDay[item.day].push({
      id: item.id,
      title: item.title,
      category: item.category ?? 'Commitment',
      day: item.day,
      startMin: item.startMin,
      endMin: item.endMin,
      fixed: true,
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
    const allowedDays = Array.isArray(task.allowedDays) && task.allowedDays.length > 0
      ? task.allowedDays.filter((d) => DAYS.includes(d))
      : DAYS;
    const minStart = Math.max(dayStartMin, task.earliestMin ?? dayStartMin);
    const maxEnd = Math.min(dayEndMin, task.latestMin ?? dayEndMin);

    let placed = false;

    for (const day of allowedDays) {
      const existing = blocksByDay[day];
      for (let start = minStart; start + duration <= maxEnd; start += stepMin) {
        const end = start + duration;
        const conflict = existing.some((b) => overlaps(start, end, b.startMin, b.endMin));
        if (!conflict) {
          existing.push({
            id: task.id,
            title: task.title,
            category: task.category ?? 'Task',
            day,
            startMin: start,
            endMin: end,
            fixed: false,
            priority: task.priority ?? 1,
          });
          existing.sort((a, b) => a.startMin - b.startMin);
          placed = true;
          break;
        }
      }
      if (placed) break;
    }

    if (!placed) {
      unplaced.push(task);
    }
  }

  let scheduledMinutes = 0;
  let fixedMinutes = 0;
  let flexibleMinutes = 0;

  for (const day of DAYS) {
    for (const block of blocksByDay[day]) {
      const dur = block.endMin - block.startMin;
      scheduledMinutes += dur;
      if (block.fixed) fixedMinutes += dur;
      else flexibleMinutes += dur;
    }
  }

  const totalWindowMinutes = DAYS.length * (dayEndMin - dayStartMin);

  return {
    blocksByDay,
    unplaced,
    stats: {
      scheduledMinutes,
      fixedMinutes,
      flexibleMinutes,
      totalWindowMinutes,
      utilization: Number((scheduledMinutes / totalWindowMinutes).toFixed(3)),
    },
  };
}
