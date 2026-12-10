/**
 * Double-entry time and budget ledger validator and category rollup engine.
 * Every ledger transaction contains postings with integer amounts (`USD_CENTS` or `MINUTES`).
 * A valid double-entry transaction sums to exactly 0 per unit.
 */

export const VALID_UNITS = Object.freeze(['USD_CENTS', 'MINUTES']);
const TIME_POOL_CATEGORIES = new Set(['Unallocated', 'Pool', 'Available', 'Budget']);

function centsToUsd(cents) {
  return Number((cents / 100).toFixed(2));
}

function minutesToHours(minutes) {
  return Number((minutes / 60).toFixed(2));
}

function parseAccount(account) {
  const [root, ...rest] = account.split(':');
  const category = rest.length > 0 ? rest.join(':') : root;
  return { root, category };
}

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

/**
 * Separates Time (hours) and Budget (USD) category rollups plus net balance/savings metrics.
 */
export function computeCategoryRollups(balances, trialTotals = { USD_CENTS: 0, MINUTES: 0 }) {
  const timeCategories = {};
  const byCategoryHours = {};
  let totalAllocatedMinutes = 0;
  let poolMinutes = 0;

  for (const [account, minutes] of Object.entries(balances.MINUTES ?? {})) {
    const { root, category } = parseAccount(account);
    if (root === 'Time' && TIME_POOL_CATEGORIES.has(category)) {
      poolMinutes += minutes;
      continue;
    }
    const key = root === 'Time' ? category : account;
    const prevMinutes = timeCategories[key]?.minutes ?? 0;
    const nextMinutes = prevMinutes + minutes;
    const nextHours = minutesToHours(nextMinutes);
    timeCategories[key] = { minutes: nextMinutes, hours: nextHours };
    byCategoryHours[key] = nextHours;
    totalAllocatedMinutes += minutes;
  }

  const timeRollup = {
    unit: 'HOURS',
    totalAllocatedMinutes,
    totalAllocatedHours: minutesToHours(totalAllocatedMinutes),
    poolMinutes,
    poolHours: minutesToHours(poolMinutes),
    netMinutes: trialTotals.MINUTES ?? 0,
    netHours: minutesToHours(trialTotals.MINUTES ?? 0),
    categories: timeCategories,
    byCategoryHours,
  };

  const incomeCategories = {};
  const expenseCategories = {};
  const byCategoryUsd = {};
  const assetAccounts = {};
  const savingsAccounts = {};

  let incomeCents = 0;
  let expenseCents = 0;
  let assetsCents = 0;
  let dedicatedSavingsCents = 0;
  let liabilitiesCents = 0;

  for (const [account, amountCents] of Object.entries(balances.USD_CENTS ?? {})) {
    const { root, category } = parseAccount(account);
    if (root === 'Income') {
      const earnedCents = -amountCents;
      incomeCents += earnedCents;
      const next = (incomeCategories[category]?.cents ?? 0) + earnedCents;
      incomeCategories[category] = { cents: next, usd: centsToUsd(next) };
    } else if (root === 'Expenses') {
      expenseCents += amountCents;
      const next = (expenseCategories[category]?.cents ?? 0) + amountCents;
      const usd = centsToUsd(next);
      expenseCategories[category] = { cents: next, usd };
      byCategoryUsd[category] = usd;
    } else if (root === 'Savings') {
      dedicatedSavingsCents += amountCents;
      assetsCents += amountCents;
      const next = (savingsAccounts[category]?.cents ?? 0) + amountCents;
      savingsAccounts[category] = { cents: next, usd: centsToUsd(next) };
    } else if (root === 'Assets') {
      assetsCents += amountCents;
      const next = (assetAccounts[category]?.cents ?? 0) + amountCents;
      assetAccounts[category] = { cents: next, usd: centsToUsd(next) };
    } else if (root === 'Liabilities') {
      liabilitiesCents += -amountCents;
    }
  }

  const netBalanceCents = incomeCents - expenseCents;
  const netWorthCents = assetsCents - liabilitiesCents;
  const savingsRate = incomeCents > 0 ? Number((netBalanceCents / incomeCents).toFixed(4)) : 0;

  const budgetRollup = {
    unit: 'USD',
    incomeCents,
    incomeUsd: centsToUsd(incomeCents),
    expenseCents,
    expenseUsd: centsToUsd(expenseCents),
    netBalanceCents,
    netBalanceUsd: centsToUsd(netBalanceCents),
    savingsCents: netBalanceCents,
    savingsUsd: centsToUsd(netBalanceCents),
    dedicatedSavingsCents,
    dedicatedSavingsUsd: centsToUsd(dedicatedSavingsCents),
    savingsRate,
    assetsCents,
    assetsUsd: centsToUsd(assetsCents),
    liabilitiesCents,
    liabilitiesUsd: centsToUsd(liabilitiesCents),
    netWorthCents,
    netWorthUsd: centsToUsd(netWorthCents),
    incomeCategories,
    expenseCategories,
    byCategoryUsd,
    assetAccounts,
    savingsAccounts,
  };

  return { timeRollup, budgetRollup };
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

  const { timeRollup, budgetRollup } = computeCategoryRollups(balances, trialTotals);

  return {
    entryCount: entries.length,
    balanced: trialTotals.USD_CENTS === 0 && trialTotals.MINUTES === 0,
    trialTotals,
    balances,
    timeRollup,
    budgetRollup,
  };
}
