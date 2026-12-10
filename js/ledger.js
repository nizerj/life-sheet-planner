/**
 * Simple double-entry time and budget ledger validator.
 * Every ledger transaction contains postings with integer amounts (`USD_CENTS` or `MINUTES`).
 * A valid double-entry transaction sums to exactly 0 per unit.
 */

export const VALID_UNITS = Object.freeze(['USD_CENTS', 'MINUTES']);

export function validateEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    throw new Error('Ledger entry must be an object');
  }
  if (!Array.isArray(entry.postings) || entry.postings.length < 2) {
    throw new Error(`Entry "${entry.id ?? 'unknown'}" must have at least 2 postings`);
  }

  const sumsByUnit = {};

  for (const posting of entry.postings) {
    if (!posting.account || typeof posting.account !== 'string') {
      throw new Error(`Entry "${entry.id}" has posting without account`);
    }
    if (!VALID_UNITS.includes(posting.unit)) {
      throw new Error(`Entry "${entry.id}" has unsupported unit: ${posting.unit}`);
    }
    if (!Number.isInteger(posting.amount)) {
      throw new Error(`Entry "${entry.id}" amount must be an integer, got ${posting.amount}`);
    }
    sumsByUnit[posting.unit] = (sumsByUnit[posting.unit] ?? 0) + posting.amount;
  }

  for (const [unit, net] of Object.entries(sumsByUnit)) {
    if (net !== 0) {
      throw new Error(`Unbalanced entry "${entry.id}" for ${unit}: net=${net} (expected 0)`);
    }
  }

  return true;
}

export function reconcileLedger(entries) {
  const balances = {
    USD_CENTS: {},
    MINUTES: {},
  };
  const trialTotals = {
    USD_CENTS: 0,
    MINUTES: 0,
  };

  for (const entry of entries) {
    validateEntry(entry);
    for (const p of entry.postings) {
      balances[p.unit][p.account] = (balances[p.unit][p.account] ?? 0) + p.amount;
      trialTotals[p.unit] += p.amount;
    }
  }

  return {
    entryCount: entries.length,
    balanced: trialTotals.USD_CENTS === 0 && trialTotals.MINUTES === 0,
    trialTotals,
    balances,
  };
}
