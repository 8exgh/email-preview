import { describe, it, expect, afterEach } from 'vitest';
import { pickSender } from '../src/gmail/gmail-preview.js';

describe('pickSender', () => {
  afterEach(() => {
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASSWORD;
  });

  it('sends from the preview account when it has an app password', () => {
    expect(pickSender({ address: 'p@gmail.com', appPassword: 'abcd efgh ijkl mnop', session: null }))
      .toEqual({ host: 'smtp.gmail.com', port: 465, user: 'p@gmail.com', pass: 'abcdefghijklmnop' });
  });

  it('falls back to the system SMTP sender when there is no app password', () => {
    process.env.SMTP_USER = 'ops@gmail.com';
    process.env.SMTP_PASSWORD = 'zzzz zzzz';
    expect(pickSender({ address: 'p@gmail.com', appPassword: '', session: null }))
      .toEqual({ host: 'smtp.gmail.com', port: 465, user: 'ops@gmail.com', pass: 'zzzzzzzz' });
  });

  it('explains when neither is available', () => {
    expect(() => pickSender({ address: 'p@gmail.com', appPassword: '', session: null })).toThrowError(/no app password/);
  });
});
