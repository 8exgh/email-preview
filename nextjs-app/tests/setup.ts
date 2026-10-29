import Database from 'better-sqlite3';
import { beforeEach } from 'vitest';
import { useEventStoreForTests } from '@/lib/db/event-store';
import { useSystemDbForTests } from '@/lib/db/system';

process.env.JWT_SECRET = 'test-secret';
process.env.BACKGROUND_PROCESSOR_API_KEY = 'test-processor-key';
process.env.APP_BASE_URL = 'https://email-preview.test';

// Every test gets fresh in-memory databases
beforeEach(() => {
  useEventStoreForTests(new Database(':memory:'));
  useSystemDbForTests(new Database(':memory:'));
});
