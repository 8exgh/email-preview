import { NextRequest } from 'next/server';
import crypto from 'crypto';
import { verifyAdminToken } from './jwt';
import { authenticateApiKey } from './api-keys';
import { getLogger } from '@/lib/logger';

const log = getLogger('auth/middleware');

// Three callers, three credentials:
//   admin      - JWT from the email-code sign in (Authorization: Bearer <jwt>)
//   API client - key created by the admin (X-API-Key: ep_... or Authorization: Bearer ep_...)
//   processor  - a BACKGROUND_PROCESSOR_API_KEY (X-API-Key); see getProcessorKeys

export type Principal =
  | { kind: 'admin'; email: string }
  | { kind: 'client'; apiKeyId: string; description: string }
  | { kind: 'processor' };

export type AuthResult = { ok: true; principal: Principal } | { ok: false; error: string };

function bearer(request: NextRequest): string | null {
  const header = request.headers.get('Authorization');
  return header && header.startsWith('Bearer ') ? header.substring(7).trim() : null;
}

function presentedApiKey(request: NextRequest): string | null {
  return request.headers.get('X-API-Key')?.trim() || bearer(request);
}

// BACKGROUND_PROCESSOR_API_KEY is the Linux processor's; the Windows Outlook
// worker gets its own in BACKGROUND_PROCESSOR_API_KEYS_EXTRA (comma-separated),
// so either can be rotated alone.
export function getProcessorKeys(): string[] {
  const primary = process.env.BACKGROUND_PROCESSOR_API_KEY;
  if (!primary) {
    throw new Error('BACKGROUND_PROCESSOR_API_KEY environment variable must be set');
  }
  const extra = (process.env.BACKGROUND_PROCESSOR_API_KEYS_EXTRA || '').split(',').map(k => k.trim()).filter(Boolean);
  return [primary, ...extra];
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function requireAdmin(request: NextRequest): AuthResult {
  const token = bearer(request);
  if (!token) return { ok: false, error: 'Admin sign-in required' };
  const payload = verifyAdminToken(token);
  if (!payload) {
    log.debug('Admin auth failed: invalid token');
    return { ok: false, error: 'Invalid or expired session' };
  }
  return { ok: true, principal: { kind: 'admin', email: payload.sub } };
}

export function requireClient(request: NextRequest): AuthResult {
  const key = presentedApiKey(request);
  if (!key) return { ok: false, error: 'API key required (X-API-Key header)' };
  const record = authenticateApiKey(key);
  if (!record) {
    log.debug('Client auth failed: unknown or revoked API key');
    return { ok: false, error: 'Invalid API key' };
  }
  return { ok: true, principal: { kind: 'client', apiKeyId: record.id, description: record.description } };
}

export function requireProcessor(request: NextRequest): AuthResult {
  const key = request.headers.get('X-API-Key');
  if (!key || !getProcessorKeys().some(known => safeEqual(key, known))) {
    return { ok: false, error: 'Valid processor API key required' };
  }
  return { ok: true, principal: { kind: 'processor' } };
}

// Status and download endpoints serve the key that submitted the email, and
// the admin for everything.
export function requireClientOrAdmin(request: NextRequest): AuthResult {
  const key = presentedApiKey(request);
  if (key && key.startsWith('ep_')) return requireClient(request);
  const admin = requireAdmin(request);
  if (admin.ok) return admin;
  return { ok: false, error: 'API key or admin sign-in required' };
}

export function canAccessEmail(principal: Principal, ownerApiKeyId: string): boolean {
  if (principal.kind === 'admin') return true;
  if (principal.kind === 'client') return principal.apiKeyId === ownerApiKeyId;
  return false;
}
