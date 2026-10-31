import { describe, it, expect, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { requireProcessor, getProcessorKeys } from '@/lib/auth/middleware';

function requestWithKey(key: string): NextRequest {
  return new NextRequest('http://localhost/api/queries/previews-to-render', { headers: { 'X-API-Key': key } });
}

describe('processor keys', () => {
  afterEach(() => {
    delete process.env.BACKGROUND_PROCESSOR_API_KEYS_EXTRA;
  });

  it('accepts the primary key and any extra worker key, nothing else', () => {
    process.env.BACKGROUND_PROCESSOR_API_KEYS_EXTRA = 'windows-worker-key, spare-key';
    expect(getProcessorKeys()).toEqual(['test-processor-key', 'windows-worker-key', 'spare-key']);
    expect(requireProcessor(requestWithKey('test-processor-key')).ok).toBe(true);
    expect(requireProcessor(requestWithKey('windows-worker-key')).ok).toBe(true);
    expect(requireProcessor(requestWithKey('spare-key')).ok).toBe(true);
    expect(requireProcessor(requestWithKey('nope')).ok).toBe(false);
    expect(requireProcessor(requestWithKey('')).ok).toBe(false);
  });

  it('works with no extra keys configured', () => {
    expect(getProcessorKeys()).toEqual(['test-processor-key']);
    expect(requireProcessor(requestWithKey('windows-worker-key')).ok).toBe(false);
  });
});
