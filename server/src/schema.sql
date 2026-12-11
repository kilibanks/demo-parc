CREATE TABLE IF NOT EXISTS companies (
  id    SERIAL PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS users (
  id             SERIAL PRIMARY KEY,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('customer', 'transporter', 'admin')),
  company_id     INTEGER REFERENCES companies(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((role = 'transporter') = (company_id IS NOT NULL))
);

-- Sign-ups waiting for the SMS code. An account is created only after the code is confirmed.
CREATE TABLE IF NOT EXISTS pending_registrations (
  id             UUID PRIMARY KEY,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  code_hash      TEXT NOT NULL,
  attempts       INTEGER NOT NULL DEFAULT 0,
  expires_at     TIMESTAMPTZ NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trips (
  id                   SERIAL PRIMARY KEY,
  company_id           INTEGER NOT NULL REFERENCES companies(id),
  vehicle_reg          TEXT NOT NULL,
  driver_name          TEXT NOT NULL,
  driver_phone         TEXT,
  origin               TEXT NOT NULL,
  destination          TEXT NOT NULL,
  departs_at           TIMESTAMPTZ NOT NULL,
  eta                  TIMESTAMPTZ NOT NULL,
  original_eta         TIMESTAMPTZ NOT NULL,
  status               TEXT NOT NULL DEFAULT 'scheduled'
                       CHECK (status IN ('scheduled', 'in_transit', 'arrived', 'cancelled')),
  delay_reason         TEXT,
  departed_at          TIMESTAMPTZ,
  arrived_at           TIMESTAMPTZ,
  overdue_notified_at  TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (eta > departs_at)
);

CREATE TABLE IF NOT EXISTS parcels (
  id                 SERIAL PRIMARY KEY,
  tracking_code      TEXT NOT NULL UNIQUE,
  company_id         INTEGER NOT NULL REFERENCES companies(id),
  trip_id            INTEGER REFERENCES trips(id),
  sender_name        TEXT NOT NULL,
  sender_phone       TEXT NOT NULL,
  receiver_name      TEXT NOT NULL,
  receiver_phone     TEXT NOT NULL,
  description        TEXT NOT NULL,
  weight_kg          NUMERIC(7, 2),
  declared_value     INTEGER,
  fee                INTEGER,
  paid               BOOLEAN NOT NULL DEFAULT false,
  origin             TEXT NOT NULL,
  destination        TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'booked'
                     CHECK (status IN ('booked', 'received', 'loaded', 'in_transit',
                                       'arrived', 'collected', 'cancelled')),
  collected_by       TEXT,
  code_attempts      INTEGER NOT NULL DEFAULT 0,
  code_locked_until  TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at        TIMESTAMPTZ,
  collected_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS parcels_sender_idx   ON parcels (sender_phone);
CREATE INDEX IF NOT EXISTS parcels_receiver_idx ON parcels (receiver_phone);
CREATE INDEX IF NOT EXISTS parcels_company_idx  ON parcels (company_id, status);
CREATE INDEX IF NOT EXISTS parcels_trip_idx     ON parcels (trip_id);

CREATE TABLE IF NOT EXISTS parcel_events (
  id             SERIAL PRIMARY KEY,
  parcel_id      INTEGER NOT NULL REFERENCES parcels(id),
  description    TEXT NOT NULL,
  actor_user_id  INTEGER REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_parcel_idx ON parcel_events (parcel_id);

-- audience: 'all' = everyone on the parcel; 'sender' / 'receiver' = that person and the transporter.
CREATE TABLE IF NOT EXISTS messages (
  id              SERIAL PRIMARY KEY,
  parcel_id       INTEGER NOT NULL REFERENCES parcels(id),
  author_user_id  INTEGER REFERENCES users(id),
  author_role     TEXT NOT NULL CHECK (author_role IN ('sender', 'receiver', 'transporter', 'system')),
  author_name     TEXT NOT NULL,
  audience        TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'sender', 'receiver')),
  body            TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_parcel_idx ON messages (parcel_id, id);

CREATE TABLE IF NOT EXISTS message_reads (
  user_id          INTEGER NOT NULL REFERENCES users(id),
  parcel_id        INTEGER NOT NULL REFERENCES parcels(id),
  last_message_id  INTEGER NOT NULL,
  PRIMARY KEY (user_id, parcel_id)
);

CREATE TABLE IF NOT EXISTS sms_log (
  id          SERIAL PRIMARY KEY,
  phone       TEXT NOT NULL,
  body        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'console')),
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
