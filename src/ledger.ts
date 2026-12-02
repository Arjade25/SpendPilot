import type { PoolClient } from 'pg';
import { pool, withTx } from './db.js';

export interface PostingInput { account: string; amountPaise: bigint }
export interface TransactionInput { occurredAt: Date; description?: string; postings: PostingInput[] }
export class LedgerError extends Error {}

function validate(postings: PostingInput[]): void {
  if (postings.length < 2) throw new LedgerError('need at least 2 postings');
  let sum = 0n;
  for (const p of postings) {
    if (p.amountPaise === 0n) throw new LedgerError(`zero posting to ${p.account}`);
    sum += p.amountPaise;
  }
  if (sum !== 0n) throw new LedgerError(`unbalanced by ${sum} paise`);
}

async function insertTransaction(
  c: PoolClient,
  tx: TransactionInput,
  link: { rawEventId?: bigint; reversesId?: bigint } = {},
): Promise<bigint> {
  validate(tx.postings);
  const { rows: [t] } = await c.query(
    `INSERT INTO transactions (occurred_at, description, raw_event_id, reverses_id)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [tx.occurredAt, tx.description ?? null, link.rawEventId ?? null, link.reversesId ?? null],
  );
  for (const p of tx.postings) {
    const res = await c.query(
      `INSERT INTO postings (transaction_id, account_id, amount_paise)
       SELECT $1, id, $3 FROM accounts WHERE name = $2`,
      [t.id, p.account, p.amountPaise],
    );
    if (res.rowCount !== 1) throw new LedgerError(`unknown account: ${p.account}`);
  }
  return t.id;
}

export function postTransaction(tx: TransactionInput): Promise<bigint> {
  return withTx((c) => insertTransaction(c, tx));
}

export function ingest<P>(
  event: { source: string; idempotencyKey: string; payload: P },
  toTransaction: (payload: P) => TransactionInput,
): Promise<{ transactionId: bigint | null; duplicate: boolean }> {
  return withTx(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO raw_events (source, idempotency_key, payload)
       VALUES ($1, $2, $3)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [event.source, event.idempotencyKey, JSON.stringify(event.payload)],
    );
    if (rows.length === 0) return { transactionId: null, duplicate: true };
    const id = await insertTransaction(c, toTransaction(event.payload), { rawEventId: rows[0].id });
    return { transactionId: id, duplicate: false };
  });
}

export function reverseTransaction(id: bigint, occurredAt: Date): Promise<bigint> {
  return withTx(async (c) => {
    const { rows } = await c.query(
      `SELECT a.name AS account, p.amount_paise
       FROM postings p JOIN accounts a ON a.id = p.account_id
       WHERE p.transaction_id = $1`,
      [id],
    );
    if (rows.length === 0) throw new LedgerError(`transaction ${id} not found`);
    return insertTransaction(
      c,
      {
        occurredAt,
        description: `Reversal of #${id}`,
        postings: rows.map((r) => ({ account: r.account, amountPaise: -r.amount_paise })),
      },
      { reversesId: id },
    );
  });
}

export async function getBalance(account: string): Promise<bigint> {
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(p.amount_paise), 0)::bigint AS balance
     FROM postings p JOIN accounts a ON a.id = p.account_id
     WHERE a.name = $1`,
    [account],
  );
  return rows[0].balance;
}