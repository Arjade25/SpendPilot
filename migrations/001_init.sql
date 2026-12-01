DROP TABLE IF EXISTS postings, transactions, accounts, raw_events;

CREATE TABLE raw_events (
  id              BIGSERIAL PRIMARY KEY,
  source          TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  payload         JSONB NOT NULL,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE accounts (
  id    BIGSERIAL PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  type  TEXT NOT NULL CHECK (type IN ('asset','liability','income','expense','equity'))
);

CREATE TABLE transactions (
  id            BIGSERIAL PRIMARY KEY,
  occurred_at   TIMESTAMPTZ NOT NULL,
  description   TEXT,
  raw_event_id  BIGINT REFERENCES raw_events(id),
  reverses_id   BIGINT UNIQUE REFERENCES transactions(id)   -- a transaction can be reversed only once
);

CREATE TABLE postings (
  id              BIGSERIAL PRIMARY KEY,
  transaction_id  BIGINT NOT NULL REFERENCES transactions(id),
  account_id      BIGINT NOT NULL REFERENCES accounts(id),
  amount_paise    BIGINT NOT NULL CHECK (amount_paise <> 0)
);

CREATE INDEX ON postings (transaction_id);
CREATE INDEX ON postings (account_id);