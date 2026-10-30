import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// System database: API keys and admin login codes. The domain (submitted
// emails and their previews) lives in the event store, see event-store.ts.

function getDatabasePath(): string {
  return process.env.DATABASE_PATH || './data/system.db';
}

let db: Database.Database | null = null;

export function getSystemDb(): Database.Database {
  if (!db) {
    const file = getDatabasePath();
    if (file !== ':memory:') {
      fs.mkdirSync(path.dirname(file), { recursive: true });
    }
    db = new Database(file);
    db.pragma('journal_mode = WAL');
    initializeSystemDb(db);
  }
  return db;
}

// Tests swap in an in-memory database
export function useSystemDbForTests(testDb: Database.Database): void {
  db = testDb;
  initializeSystemDb(testDb);
}

function initializeSystemDb(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      key_hash TEXT UNIQUE NOT NULL,
      key_prefix TEXT NOT NULL,
      description TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER,
      revoked_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS login_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      consumed_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_login_codes_email ON login_codes(email, created_at);
  `);
}

export interface ApiKeyRecord {
  id: string;
  key_hash: string;
  key_prefix: string;
  description: string;
  created_by: string;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
}

export function insertApiKey(record: Omit<ApiKeyRecord, 'last_used_at' | 'revoked_at'>): void {
  getSystemDb().prepare(`
    INSERT INTO api_keys (id, key_hash, key_prefix, description, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(record.id, record.key_hash, record.key_prefix, record.description, record.created_by, record.created_at);
}

export function getApiKeyByHash(keyHash: string): ApiKeyRecord | undefined {
  return getSystemDb().prepare('SELECT * FROM api_keys WHERE key_hash = ?').get(keyHash) as ApiKeyRecord | undefined;
}

export function getApiKeyById(id: string): ApiKeyRecord | undefined {
  return getSystemDb().prepare('SELECT * FROM api_keys WHERE id = ?').get(id) as ApiKeyRecord | undefined;
}

export function listApiKeys(): ApiKeyRecord[] {
  return getSystemDb().prepare('SELECT * FROM api_keys ORDER BY created_at DESC').all() as ApiKeyRecord[];
}

export function touchApiKey(id: string, at: number): void {
  getSystemDb().prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(at, id);
}

export function revokeApiKey(id: string, at: number): boolean {
  const result = getSystemDb()
    .prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
    .run(at, id);
  return result.changes === 1;
}

export interface LoginCodeRecord {
  id: number;
  email: string;
  code_hash: string;
  expires_at: number;
  attempts: number;
  consumed_at: number | null;
  created_at: number;
}

export function insertLoginCode(params: { email: string; codeHash: string; expiresAt: number; createdAt: number }): void {
  getSystemDb().prepare(`
    INSERT INTO login_codes (email, code_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(params.email, params.codeHash, params.expiresAt, params.createdAt);
}

export function getLatestLoginCode(email: string): LoginCodeRecord | undefined {
  return getSystemDb()
    .prepare('SELECT * FROM login_codes WHERE email = ? ORDER BY created_at DESC, id DESC LIMIT 1')
    .get(email) as LoginCodeRecord | undefined;
}

export function incrementLoginCodeAttempts(id: number): void {
  getSystemDb().prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?').run(id);
}

export function consumeLoginCode(id: number, at: number): void {
  getSystemDb().prepare('UPDATE login_codes SET consumed_at = ? WHERE id = ?').run(at, id);
}

export function deleteExpiredLoginCodes(now: number): void {
  getSystemDb().prepare('DELETE FROM login_codes WHERE expires_at < ?').run(now - 24 * 60 * 60 * 1000);
}

// ---------------------------------------------------------------------------
// Gmail account used for the "gmail" preview: the processor sends the email
// from this account to itself over SMTP (app password) and reads it back in a
// browser session the admin captured once. Settings, not domain, so they live
// here rather than in the event store. The data directory is mode 700.

export interface GmailAccount {
  address: string;
  app_password: string;
  session_json: string | null;   // Playwright storageState (cookies) for mail.google.com
  session_uploaded_at: number | null;
  updated_at: number;
  last_ok_at: number | null;
  last_error: string | null;
  last_error_at: number | null;
}

function ensureGmailTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS gmail_account (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      address TEXT NOT NULL,
      app_password TEXT NOT NULL,
      session_json TEXT,
      session_uploaded_at INTEGER,
      updated_at INTEGER NOT NULL,
      last_ok_at INTEGER,
      last_error TEXT,
      last_error_at INTEGER
    );
  `);
}

export function getGmailAccount(): GmailAccount | undefined {
  const db = getSystemDb();
  ensureGmailTable(db);
  return db.prepare('SELECT * FROM gmail_account WHERE id = 1').get() as GmailAccount | undefined;
}

export function saveGmailAccount(params: { address: string; appPassword: string }, now = Date.now()): void {
  const db = getSystemDb();
  ensureGmailTable(db);
  db.prepare(`
    INSERT INTO gmail_account (id, address, app_password, updated_at)
    VALUES (1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET address = excluded.address, app_password = excluded.app_password,
      updated_at = excluded.updated_at, last_error = NULL, last_error_at = NULL
  `).run(params.address, params.appPassword, now);
}

export function saveGmailSession(sessionJson: string, now = Date.now()): boolean {
  const db = getSystemDb();
  ensureGmailTable(db);
  const result = db.prepare(`
    UPDATE gmail_account SET session_json = ?, session_uploaded_at = ?, updated_at = ?, last_error = NULL, last_error_at = NULL WHERE id = 1
  `).run(sessionJson, now, now);
  return result.changes === 1;
}

export function recordGmailResult(ok: boolean, error: string | null, now = Date.now()): void {
  const db = getSystemDb();
  ensureGmailTable(db);
  if (ok) {
    db.prepare('UPDATE gmail_account SET last_ok_at = ? WHERE id = 1').run(now);
  } else {
    db.prepare('UPDATE gmail_account SET last_error = ?, last_error_at = ? WHERE id = 1').run(error, now);
  }
}

export function clearGmailAccount(): void {
  const db = getSystemDb();
  ensureGmailTable(db);
  db.prepare('DELETE FROM gmail_account WHERE id = 1').run();
}
