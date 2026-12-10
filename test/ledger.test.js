import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileLedger, validateEntry } from '../js/ledger.js';

test('reconcileLedger validates balanced multi-unit entries and computes balances', () => {
  const summary = reconcileLedger([
    {
      id: 'e1',
      postings: [
        { account: 'Assets:Cash', unit: 'USD_CENTS', amount: 5000 },
        { account: 'Income:Bonus', unit: 'USD_CENTS', amount: -5000 },
      ],
    },
    {
      id: 'e2',
      postings: [
        { account: 'Expenses:Coffee', unit: 'USD_CENTS', amount: 450 },
        { account: 'Assets:Cash', unit: 'USD_CENTS', amount: -450 },
      ],
    },
    {
      id: 'e3',
      postings: [
        { account: 'Time:Craft', unit: 'MINUTES', amount: 120 },
        { account: 'Time:Pool', unit: 'MINUTES', amount: -120 },
      ],
    },
  ]);

  assert.equal(summary.balanced, true);
  assert.equal(summary.balances.USD_CENTS['Assets:Cash'], 4550);
  assert.equal(summary.balances.MINUTES['Time:Craft'], 120);
});

test('validateEntry rejects unbalanced or single-posting transactions', () => {
  assert.throws(
    () =>
      validateEntry({
        id: 'bad-1',
        postings: [
          { account: 'Assets:Cash', unit: 'USD_CENTS', amount: 100 },
          { account: 'Expenses:Misc', unit: 'USD_CENTS', amount: -90 },
        ],
      }),
    /Unbalanced entry/
  );

  assert.throws(
    () =>
      validateEntry({
        id: 'bad-2',
        postings: [{ account: 'Assets:Cash', unit: 'USD_CENTS', amount: 0 }],
      }),
    /at least 2 postings/
  );
});
