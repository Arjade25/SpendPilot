import { describe, it, expect } from 'vitest';
import { pool } from '../src/db.js';
import { postTransaction, ingest, reverseTransaction, getBalance, LedgerError } from '../src/ledger.js';

// Fixed time for deterministic tests (UTC)
const T0 = new Date('2026-11-30T09:00:00Z');

// Test data builder: a balanced ride of any amount
const ride = (paise: bigint) => ({
  occurredAt: T0,
  description: 'Rapido ride',
  postings: [
    { account: 'expenses:travel',     amountPaise: paise },
    { account: 'assets:hdfc-savings', amountPaise: -paise },
  ],
});

describe('ledger invariants', () => {
  // Validation + atomicity under partial failure
  it('accepts balanced transactions and writes nothing when one fails', async () => {
    await postTransaction(ride(8700n));
    expect(await getBalance('expenses:travel')).toBe(8700n);

    // Unbalanced: rejected by validate() before any SQL runs
    await expect(postTransaction({ ...ride(0n), postings: [
      { account: 'expenses:travel',     amountPaise: 8700n },
      { account: 'assets:hdfc-savings', amountPaise: -8200n },
    ] })).rejects.toThrow(LedgerError);

    // Balanced but the second account doesn't exist: the first posting is inserted, then rolled back
    await expect(postTransaction({ ...ride(0n), postings: [
      { account: 'expenses:travel',       amountPaise: 500n },
      { account: 'assets:does-not-exist', amountPaise: -500n },
    ] })).rejects.toThrow('unknown account');

    // Still 8700: nothing from the failed attempts survived
    expect(await getBalance('expenses:travel')).toBe(8700n);
  });

  // Idempotency
  it('ingesting the same event twice creates one transaction', async () => {
    const event = { source: 'sms', idempotencyKey: 'hdfc:upi:123456', payload: { amount: 8700 } };
    const toTx = (p: { amount: number }) => ride(BigInt(p.amount));

    expect((await ingest(event, toTx)).duplicate).toBe(false);
    expect((await ingest(event, toTx)).duplicate).toBe(true);
    expect(await getBalance('expenses:travel')).toBe(8700n);
  });

  // Compensating transactions + database-enforced invariants
  it('a reversal restores balances exactly, and only once', async () => {
    const id = await postTransaction(ride(8700n));
    await reverseTransaction(id, T0);

    expect(await getBalance('expenses:travel')).toBe(0n);
    expect(await getBalance('assets:hdfc-savings')).toBe(0n);

    // UNIQUE(reverses_id) blocks a second reversal
    await expect(reverseTransaction(id, T0)).rejects.toThrow();
  });

  // Whole-ledger audit query
  it('every transaction in the ledger sums to zero', async () => {
    await postTransaction(ride(8700n));
    await postTransaction(ride(15000n));
    const { rows } = await pool.query(
      `SELECT transaction_id FROM postings GROUP BY 1 HAVING SUM(amount_paise) <> 0`,
    );
    expect(rows).toHaveLength(0);
  });
});