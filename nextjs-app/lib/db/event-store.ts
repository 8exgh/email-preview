import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { Event } from '@/types/events';

// Append-only event store. One database for the whole system: email ids are
// minted by API clients and must be unique system-wide, so there is no
// per-tenant partitioning. Binary payloads (the submitted zip, the rendered
// PNGs) ride on the event that produced them, as in inventory-shopify.

function getEventStorePath(): string {
  return process.env.EVENT_STORE_PATH || './data/events.db';
}

let db: Database.Database | null = null;

export function getEventStore(): Database.Database {
  if (!db) {
    const file = getEventStorePath();
    if (file !== ':memory:') {
      fs.mkdirSync(path.dirname(file), { recursive: true });
    }
    db = new Database(file);
    db.pragma('journal_mode = WAL');
    initializeEventStore(db);
  }
  return db;
}

export function useEventStoreForTests(testDb: Database.Database): void {
  db = testDb;
  initializeEventStore(testDb);
}

function initializeEventStore(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aggregate_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      event_data TEXT NOT NULL,
      payload_blob BLOB,
      timestamp INTEGER NOT NULL,
      version INTEGER NOT NULL,
      UNIQUE(aggregate_id, version)
    );

    CREATE INDEX IF NOT EXISTS idx_events_aggregate ON events(aggregate_id, version);
    CREATE INDEX IF NOT EXISTS idx_events_type ON events(event_type);
    CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
  `);
}

export interface InsertEventParams {
  aggregateId: string;
  eventType: string;
  eventData: string;
  payloadBlob?: Buffer | null;
  timestamp: number;
  version: number;
}

export class ConcurrencyError extends Error {
  constructor(aggregateId: string, version: number) {
    super(`Concurrent write on ${aggregateId} at version ${version}`);
    this.name = 'ConcurrencyError';
  }
}

// The UNIQUE(aggregate_id, version) constraint is the optimistic concurrency
// check: two writers that both loaded version n cannot both append n+1.
export function insertEvent(params: InsertEventParams): void {
  try {
    getEventStore().prepare(`
      INSERT INTO events (aggregate_id, event_type, event_data, payload_blob, timestamp, version)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      params.aggregateId,
      params.eventType,
      params.eventData,
      params.payloadBlob || null,
      params.timestamp,
      params.version
    );
  } catch (error: any) {
    if (String(error?.code).startsWith('SQLITE_CONSTRAINT')) {
      throw new ConcurrencyError(params.aggregateId, params.version);
    }
    throw error;
  }
}

const COLUMNS_WITHOUT_BLOB = 'id, aggregate_id, event_type, event_data, timestamp, version';

export function loadEvents(aggregateId: string): Event[] {
  return getEventStore()
    .prepare(`SELECT ${COLUMNS_WITHOUT_BLOB} FROM events WHERE aggregate_id = ? ORDER BY version ASC`)
    .all(aggregateId) as Event[];
}

// Every event in the store, blobs excluded, in commit order. Fine at this
// system's volumes (replay-everything is the MVP read model, as in the
// reference apps); a projection table is the upgrade path.
export function loadAllEvents(): Event[] {
  return getEventStore()
    .prepare(`SELECT ${COLUMNS_WITHOUT_BLOB} FROM events ORDER BY id ASC`)
    .all() as Event[];
}

export function getPayloadBlob(aggregateId: string, eventType: string): Buffer | null {
  const row = getEventStore().prepare(`
    SELECT payload_blob FROM events
    WHERE aggregate_id = ? AND event_type = ?
    ORDER BY version DESC
    LIMIT 1
  `).get(aggregateId, eventType) as { payload_blob: Buffer | null } | undefined;
  return row?.payload_blob || null;
}

// The most recent blob for one device (PreviewRendered carries the device
// in its event data). A re-render after a stale attempt wins by version.
export function getDevicePayloadBlob(aggregateId: string, eventType: string, device: string): Buffer | null {
  const row = getEventStore().prepare(`
    SELECT payload_blob FROM events
    WHERE aggregate_id = ? AND event_type = ? AND json_extract(event_data, '$.device') = ?
    ORDER BY version DESC
    LIMIT 1
  `).get(aggregateId, eventType, device) as { payload_blob: Buffer | null } | undefined;
  return row?.payload_blob || null;
}
