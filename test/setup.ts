import {readFileSync} from 'node:fs';
import {beforeEach, afterAll} from 'vitest';
import {pool} from '../src/db.js';

if (!process.env.DATABASE_URL?.includes('ledger_test')){
    throw new Error('Refusing to run: tests wipe the database. Point database url tat ledger_test');
}

const migration = readFileSync(new URL('../migrations/001_init.sql', import.meta.url), 'utf-8');

beforeEach(async () => {
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(migration);
      await pool.query(`INSERT INTO accounts (name, type) VALUES
    ('assets:hdfc-savings', 'asset'),
    ('expenses:travel',     'expense'),
    ('expenses:misc',       'expense')`);
});

afterAll(()=> pool.end());