import { ATTRIBUTES, DAYS, LEGACY_ATTRIBUTE_MAP } from './state.js';

export const RPG_ATTRIBUTES = ATTRIBUTES;
export const ATTRIBUTE_ALIASES = LEGACY_ATTRIBUTE_MAP;

/**
 * Resolves an attribute name to one of the 6 canonical RPG attributes, mapping legacy names.
 */
export function resolveAttribute(attribute) {
  if (!attribute || typeof attribute !== 'string') return null;
  if (RPG_ATTRIBUTES.includes(attribute)) return attribute;
  if (Object.hasOwn(ATTRIBUTE_ALIASES, attribute)) return ATTRIBUTE_ALIASES[attribute];
  return null;
}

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

export const DEFAULT_MILESTONE_QUESTS = Object.freeze([
  Object.freeze({
    id: 'ms-focus-ritual',
    title: 'Deep Focus Ritual',
    attribute: 'Focus',
    tier: 'Bronze',
    criteria: Object.freeze({ type: 'habit_checks', attribute: 'Focus', target: 4 }),
  }),
  Object.freeze({
    id: 'ms-vitality-cadence',
    title: 'Vitality Strider',
    attribute: 'Vitality',
    tier: 'Bronze',
    criteria: Object.freeze({ type: 'max_streak', attribute: 'Vitality', target: 3 }),
  }),
  Object.freeze({
    id: 'ms-craft-journeyman',
    title: 'Journeyman Builder',
    attribute: 'Craft',
    tier: 'Silver',
    criteria: Object.freeze({ type: 'attribute_level', attribute: 'Craft', target: 2 }),
  }),
  Object.freeze({
    id: 'ms-finance-steward',
    title: 'Balanced Steward',
    attribute: 'Finance',
    tier: 'Bronze',
    criteria: Object.freeze({ type: 'habit_checks', attribute: 'Finance', target: 4 }),
  }),
  Object.freeze({
    id: 'ms-social-connector',
    title: 'Community Pillar',
    attribute: 'Social',
    tier: 'Bronze',
    criteria: Object.freeze({ type: 'attribute_xp', attribute: 'Social', target: 50 }),
  }),
  Object.freeze({
    id: 'ms-mind-explorer',
    title: 'Reflective Mind',
    attribute: 'Mind',
    tier: 'Bronze',
    criteria: Object.freeze({ type: 'attribute_xp', attribute: 'Mind', target: 50 }),
  }),
  Object.freeze({
    id: 'ms-polymath-path',
    title: 'Sixfold Polymath',
    attribute: 'Overall',
    tier: 'Gold',
    criteria: Object.freeze({ type: 'active_attributes', target: 6 }),
  }),
]);

export const ACHIEVEMENT_CATALOG = Object.freeze([
  Object.freeze({
    id: 'first-check',
    title: 'First Step',
    description: 'Complete at least 1 habit check-in.',
    category: 'Habits',
    rarity: 'common',
    check: (ctx) => ctx.completedChecks >= 1,
  }),
  Object.freeze({
    id: 'streak-3',
    title: 'Three-Day Cadence',
    description: 'Reach a 3-day streak on any habit.',
    category: 'Streaks',
    rarity: 'common',
    check: (ctx) => ctx.maxLongestStreak >= 3,
  }),
  Object.freeze({
    id: 'streak-7',
    title: 'Full Week Mastery',
    description: 'Complete all 7 days in a single habit streak.',
    category: 'Streaks',
    rarity: 'rare',
    check: (ctx) => ctx.maxLongestStreak >= 7,
  }),
  Object.freeze({
    id: 'consistency-80',
    title: 'Reliable Rhythm',
    description: 'Reach at least 80% weekly habit consistency.',
    category: 'Habits',
    rarity: 'uncommon',
    check: (ctx) => ctx.targetChecks > 0 && ctx.habitConsistency >= 0.8,
  }),
  Object.freeze({
    id: 'quest-starter',
    title: 'Quest Finisher',
    description: 'Complete at least 1 quest.',
    category: 'Quests',
    rarity: 'common',
    check: (ctx) => ctx.completedQuests >= 1,
  }),
  Object.freeze({
    id: 'quest-veteran',
    title: 'Quest Master',
    description: 'Complete 3 or more quests.',
    category: 'Quests',
    rarity: 'rare',
    check: (ctx) => ctx.completedQuests >= 3,
  }),
  Object.freeze({
    id: 'level-3',
    title: 'Seasoned Adventurer',
    description: 'Reach overall Level 3 or higher.',
    category: 'Progression',
    rarity: 'uncommon',
    check: (ctx) => ctx.overall.level >= 3,
  }),
  Object.freeze({
    id: 'level-5',
    title: 'Systems Exemplar',
    description: 'Reach overall Level 5 or higher.',
    category: 'Progression',
    rarity: 'epic',
    check: (ctx) => ctx.overall.level >= 5,
  }),
  Object.freeze({
    id: 'domain-specialist',
    title: 'Domain Specialist',
    description: 'Reach Level 3 or higher in any single RPG attribute.',
    category: 'Attributes',
    rarity: 'uncommon',
    check: (ctx) => ctx.maxAttributeLevel >= 3,
  }),
  Object.freeze({
    id: 'sixfold-path',
    title: 'Sixfold Path',
    description: 'Earn positive XP in all 6 RPG attributes.',
    category: 'Attributes',
    rarity: 'rare',
    check: (ctx) => ctx.activeAttributes === RPG_ATTRIBUTES.length,
  }),
]);

/**
 * Evaluates a declarative quest milestone criterion against current progress metrics.
 */
export function evaluateQuestCriteria(criteria, context) {
  if (!criteria || typeof criteria !== 'object') {
    return { current: 0, target: 1, ratio: 0, completed: false };
  }

  const target = Math.max(1, Number(criteria.target ?? 1));
  const attr = resolveAttribute(criteria.attribute);
  let current = 0;

  switch (criteria.type) {
    case 'habit_checks':
      current = attr ? Number(context.checksByAttribute?.[attr] ?? 0) : Number(context.completedChecks ?? 0);
      break;
    case 'max_streak':
      current = attr ? Number(context.maxStreakByAttribute?.[attr] ?? 0) : Number(context.maxLongestStreak ?? 0);
      break;
    case 'attribute_xp':
      current = attr ? Number(context.xpByAttribute?.[attr] ?? 0) : 0;
      break;
    case 'attribute_level':
      current = attr ? levelForXp(context.xpByAttribute?.[attr] ?? 0).level : 1;
      break;
    case 'overall_level': {
      if (context.overall?.level !== undefined) {
        current = Number(context.overall.level);
      } else {
        const sumXp = Object.values(context.xpByAttribute ?? {}).reduce((s, v) => s + Number(v ?? 0), 0);
        current = levelForXp(sumXp).level;
      }
      break;
    }
    case 'active_attributes':
      current = RPG_ATTRIBUTES.filter((a) => Number(context.xpByAttribute?.[a] ?? 0) > 0).length;
      break;
    case 'completed_quests':
      current = Number(context.completedQuests ?? 0);
      break;
    case 'habit_consistency':
      current = Math.round(Number(context.habitConsistency ?? 0) * 100);
      break;
    default:
      current = 0;
  }

  const ratio = Number(Math.min(1, current / target).toFixed(3));
  return {
    current,
    target,
    ratio,
    completed: current >= target,
  };
}

/**
 * Deterministically evaluates milestone quests from built-in defaults and custom sheet quests.
 */
export function evaluateMilestoneQuests(sheet, context) {
  const seenIds = new Set();
  const milestones = [];

  for (const quest of sheet.quests ?? []) {
    if (quest.kind === 'milestone' || quest.criteria) {
      seenIds.add(quest.id);
      const evaluation = quest.criteria
        ? evaluateQuestCriteria(quest.criteria, context)
        : { current: quest.completed ? 1 : 0, target: 1, ratio: quest.completed ? 1 : 0, completed: Boolean(quest.completed) };
      milestones.push({
        id: quest.id,
        title: quest.title,
        attribute: resolveAttribute(quest.attribute) ?? quest.attribute ?? 'Overall',
        tier: quest.tier ?? 'Custom',
        xpReward: Number(quest.xpReward ?? 0),
        current: evaluation.current,
        target: evaluation.target,
        ratio: evaluation.ratio,
        completed: Boolean(quest.completed || evaluation.completed),
        source: 'sheet',
      });
    }
  }

  for (const def of DEFAULT_MILESTONE_QUESTS) {
    if (seenIds.has(def.id)) continue;
    const evaluation = evaluateQuestCriteria(def.criteria, context);
    milestones.push({
      id: def.id,
      title: def.title,
      attribute: def.attribute,
      tier: def.tier,
      xpReward: 0,
      current: evaluation.current,
      target: evaluation.target,
      ratio: evaluation.ratio,
      completed: evaluation.completed,
      source: 'milestone',
    });
  }

  return milestones;
}

/**
 * Deterministically evaluates achievement unlocks in catalog order.
 */
export function evaluateAchievements(context) {
  const list = ACHIEVEMENT_CATALOG.map((item) => ({
    id: item.id,
    title: item.title,
    description: item.description,
    category: item.category,
    rarity: item.rarity,
    unlocked: Boolean(item.check(context)),
  }));

  const unlocked = list.filter((a) => a.unlocked);
  const locked = list.filter((a) => !a.unlocked);

  return {
    unlocked,
    locked,
    list,
    unlockedCount: unlocked.length,
    totalAchievements: list.length,
  };
}

/**
 * Rolls up 6-attribute RPG progression, habit consistency, milestone quests, and achievements.
 */
export function rollupProgress(sheet) {
  const xpByAttribute = {};
  const checksByAttribute = {};
  const maxStreakByAttribute = {};

  for (const attr of RPG_ATTRIBUTES) {
    xpByAttribute[attr] = Number(sheet.attributes?.[attr] ?? 0);
    checksByAttribute[attr] = 0;
    maxStreakByAttribute[attr] = 0;
  }

  for (const [legacyAttr, targetAttr] of Object.entries(ATTRIBUTE_ALIASES)) {
    if (sheet.attributes?.[legacyAttr] !== undefined && sheet.attributes?.[targetAttr] === undefined) {
      xpByAttribute[targetAttr] += Number(sheet.attributes[legacyAttr] ?? 0);
    }
  }

  let completedChecks = 0;
  let targetChecks = 0;
  let maxLongestStreak = 0;
  const habitSummaries = [];

  for (const habit of sheet.habits ?? []) {
    const completions = habit.completions ?? {};
    const doneDays = DAYS.filter((d) => Boolean(completions[d])).length;
    const target = Number(habit.targetPerWeek ?? 5);
    const xpPerCheck = Number(habit.xpPerCheck ?? 25);
    const earnedXp = doneDays * xpPerCheck;
    const resolvedAttr = resolveAttribute(habit.attribute);
    const streak = computeHabitStreak(habit);

    if (resolvedAttr && Object.hasOwn(xpByAttribute, resolvedAttr)) {
      xpByAttribute[resolvedAttr] += earnedXp;
      checksByAttribute[resolvedAttr] += doneDays;
      if (streak.longestStreak > maxStreakByAttribute[resolvedAttr]) {
        maxStreakByAttribute[resolvedAttr] = streak.longestStreak;
      }
    }

    if (streak.longestStreak > maxLongestStreak) {
      maxLongestStreak = streak.longestStreak;
    }

    completedChecks += doneDays;
    targetChecks += target;
    habitSummaries.push({
      id: habit.id,
      title: habit.title,
      attribute: resolvedAttr ?? habit.attribute,
      doneDays,
      targetPerWeek: target,
      earnedXp,
      ...streak,
    });
  }

  const habitConsistency = targetChecks > 0 ? Number((completedChecks / targetChecks).toFixed(3)) : 1;

  const questEvalContext = {
    xpByAttribute,
    checksByAttribute,
    maxStreakByAttribute,
    completedChecks,
    targetChecks,
    maxLongestStreak,
    habitConsistency,
  };

  let completedQuests = 0;
  const questSummaries = [];
  for (const quest of sheet.quests ?? []) {
    const resolvedAttr = resolveAttribute(quest.attribute);
    const criteriaProgress = quest.criteria ? evaluateQuestCriteria(quest.criteria, questEvalContext) : null;
    const isCompleted = Boolean(quest.completed || criteriaProgress?.completed);
    if (isCompleted) {
      completedQuests += 1;
      if (resolvedAttr && Object.hasOwn(xpByAttribute, resolvedAttr)) {
        xpByAttribute[resolvedAttr] += Number(quest.xpReward ?? 0);
      }
    }
    questSummaries.push({
      id: quest.id,
      title: quest.title,
      attribute: resolvedAttr ?? quest.attribute,
      xpReward: Number(quest.xpReward ?? 0),
      completed: isCompleted,
      kind: quest.kind ?? (quest.criteria ? 'milestone' : 'standard'),
      progress: criteriaProgress,
    });
  }

  const totalXp = Object.values(xpByAttribute).reduce((sum, val) => sum + val, 0);
  const overall = levelForXp(totalXp);
  const attributeLevels = {};
  let maxAttributeLevel = 1;
  let activeAttributes = 0;

  for (const attr of RPG_ATTRIBUTES) {
    const info = levelForXp(xpByAttribute[attr]);
    attributeLevels[attr] = info;
    if (info.level > maxAttributeLevel) maxAttributeLevel = info.level;
    if (info.totalXp > 0) activeAttributes += 1;
  }

  const fullContext = {
    ...questEvalContext,
    overall,
    completedQuests,
    totalQuests: (sheet.quests ?? []).length,
    maxAttributeLevel,
    activeAttributes,
  };

  const milestoneQuests = evaluateMilestoneQuests(sheet, fullContext);
  const achievements = evaluateAchievements(fullContext);

  return {
    attributes: RPG_ATTRIBUTES,
    overall,
    attributeLevels,
    habitConsistency,
    completedChecks,
    targetChecks,
    completedQuests,
    totalQuests: (sheet.quests ?? []).length,
    habitSummaries,
    questSummaries,
    milestoneQuests,
    achievements,
  };
}
