#!/usr/bin/env node
/**
 * System-database migrations, applied at container startup before the app
 * boots (see Dockerfile CMD). Safe to run repeatedly: a __db_migration_history
 * table records applied migrations by id. Fresh databases get the current
 * schema from the app's own CREATE TABLE IF NOT EXISTS, so migrations must
 * tolerate missing tables.
 *
 * Local dev: node scripts/migrate-system-db.js
 */

const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const DATABASE_PATH = process.env.DATABASE_PATH || './data/system.db';

const MIGRATIONS = [
  // Append entries here as the schema evolves; never edit or reorder applied ones.
];

function main() {
  fs.mkdirSync(path.dirname(DATABASE_PATH), { recursive: true });
  const db = new Database(DATABASE_PATH);

  db.exec(`
    CREATE TABLE IF NOT EXISTS __db_migration_history (
      id TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const isApplied = db.prepare('SELECT 1 FROM __db_migration_history WHERE id = ?');
  const record = db.prepare('INSERT INTO __db_migration_history (id, applied_at) VALUES (?, ?)');

  for (const migration of MIGRATIONS) {
    if (isApplied.get(migration.id)) {
      console.log(`[migrate] ${migration.id}: already applied`);
      continue;
    }
    console.log(`[migrate] ${migration.id}: applying...`);
    db.transaction(() => {
      migration.run(db);
      record.run(migration.id, Date.now());
    })();
    console.log(`[migrate] ${migration.id}: applied`);
  }

  db.close();
  console.log(`[migrate] System database migrations complete (${DATABASE_PATH})`);
}

main();
