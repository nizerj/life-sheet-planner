/**
 * Core Life Sheet data model and JSON persistence helpers.
 * All data is synthetic and self-contained.
 */

export const DAYS = Object.freeze(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

export const ATTRIBUTES = Object.freeze([
  'Focus',
  'Vitality',
  'Craft',
  'Finance',
  'Social',
  'Mind',
]);

export const LEGACY_ATTRIBUTE_MAP = Object.freeze({
  Stewardship: 'Finance',
});

export function createLifeSheet(input = {}) {
  const attributes = {};
  for (const attr of ATTRIBUTES) {
    attributes[attr] = Number(input.attributes?.[attr] ?? 0);
  }
  for (const [legacyAttr, targetAttr] of Object.entries(LEGACY_ATTRIBUTE_MAP)) {
    if (input.attributes?.[legacyAttr] !== undefined && input.attributes?.[targetAttr] === undefined) {
      attributes[targetAttr] = Number(input.attributes[legacyAttr]);
    }
  }

  const sheet = {
    version: 1,
    weekId: input.weekId ?? '2026-W50',
    profile: {
      name: input.profile?.name ?? 'Alex Mercer',
      title: input.profile?.title ?? 'Systems Architect',
    },
    attributes,
    habits: Array.isArray(input.habits) ? structuredClone(input.habits) : [],
    quests: Array.isArray(input.quests) ? structuredClone(input.quests) : [],
    commitments: Array.isArray(input.commitments) ? structuredClone(input.commitments) : [],
    tasks: Array.isArray(input.tasks) ? structuredClone(input.tasks) : [],
    ledger: Array.isArray(input.ledger) ? structuredClone(input.ledger) : [],
  };

  if (input.budgetTargets && typeof input.budgetTargets === 'object' && !Array.isArray(input.budgetTargets)) {
    const cleanTargets = {};
    for (const [category, limit] of Object.entries(input.budgetTargets)) {
      const val = Number(limit);
      if (Number.isFinite(val) && val >= 0) {
        cleanTargets[category] = val;
      }
    }
    sheet.budgetTargets = cleanTargets;
  }

  if (Array.isArray(input.habitHistory)) {
    sheet.habitHistory = structuredClone(input.habitHistory);
  }

  return sheet;
}

export function validateLifeSheet(sheet) {
  if (!sheet || typeof sheet !== 'object') {
    throw new Error('Life sheet payload must be an object');
  }
  if (!sheet.profile || typeof sheet.profile.name !== 'string') {
    throw new Error('Life sheet missing profile.name');
  }
  for (const attr of ATTRIBUTES) {
    if (typeof sheet.attributes?.[attr] !== 'number' || Number.isNaN(sheet.attributes[attr])) {
      throw new Error(`Invalid attribute XP for ${attr}`);
    }
  }
  for (const listKey of ['habits', 'quests', 'commitments', 'tasks', 'ledger']) {
    if (!Array.isArray(sheet[listKey])) {
      throw new Error(`Life sheet field "${listKey}" must be an array`);
    }
  }
  return true;
}

export function serializeLifeSheet(sheet) {
  validateLifeSheet(sheet);
  return JSON.stringify(sheet, null, 2);
}

export function parseLifeSheet(jsonText) {
  const raw = JSON.parse(jsonText);
  const sheet = createLifeSheet(raw);
  validateLifeSheet(sheet);
  return sheet;
}
