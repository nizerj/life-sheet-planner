import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLifeSheet, serializeLifeSheet } from '../js/state.js';
import { buildAnalytics } from '../js/analytics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.resolve(__dirname, '..', 'fixtures', 'synthetic-week.json');

test('Synthetic weekly fixture parses, validates, and round-trips cleanly', () => {
  const rawText = fs.readFileSync(FIXTURE_PATH, 'utf8');
  const sheet = parseLifeSheet(rawText);
  assert.equal(sheet.profile.name, 'Alex Mercer');
  assert.equal(sheet.habits.length, 4);

  const reserialized = serializeLifeSheet(sheet);
  const reloaded = parseLifeSheet(reserialized);
  assert.deepEqual(reloaded, sheet);
});

test('buildAnalytics summarizes progress, schedule, and balanced ledger', () => {
  const rawText = fs.readFileSync(FIXTURE_PATH, 'utf8');
  const sheet = parseLifeSheet(rawText);
  const analytics = buildAnalytics(sheet);

  assert.ok(analytics.progress.overall.level >= 2);
  assert.equal(analytics.schedule.unplaced.length, 0);
  assert.equal(analytics.ledgerSummary.balanced, true);
  assert.equal(analytics.ledgerSummary.trialTotals.USD_CENTS, 0);
  assert.equal(analytics.ledgerSummary.trialTotals.MINUTES, 0);
});
