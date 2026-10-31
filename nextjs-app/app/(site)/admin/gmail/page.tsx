'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/Header';
import { adminFetch, getSessionEmail, getToken } from '@/lib/client/session';

interface GmailView {
  configured: boolean;
  address?: string;
  hasAppPassword?: boolean;
  hasSession?: boolean;
  sessionUploadedAt?: number | null;
  updatedAt?: number;
  lastOkAt?: number | null;
  lastError?: string | null;
  lastErrorAt?: number | null;
}

function formatDate(ts: number | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function AdminGmail() {
  const [view, setView] = useState<GmailView | null>(null);
  const [address, setAddress] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [sessionFile, setSessionFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const router = useRouter();

  const load = useCallback(async () => {
    const response = await adminFetch('/api/admin/gmail-account');
    if (response.status === 401) {
      localStorage.removeItem('token');
      router.push('/');
      return;
    }
    if (response.ok) {
      const data = await response.json();
      setView(data);
      if (data.address) setAddress(data.address);
    }
  }, [router]);

  useEffect(() => {
    if (!getToken()) {
      router.push('/');
      return;
    }
    setEmail(getSessionEmail());
    load();
  }, [router, load]);

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await adminFetch('/api/admin/gmail-account', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, appPassword })
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Could not save');
        return;
      }
      setAppPassword('');
      setNotice('Gmail account saved. Now sign the server in (step 2).');
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function uploadSession(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionFile) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const form = new FormData();
      form.set('session', sessionFile);
      const response = await adminFetch('/api/admin/gmail-account/session', { method: 'POST', body: form });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Could not upload the session');
        return;
      }
      setNotice(`Session saved (${data.cookies} Google cookies). Gmail previews can run now.`);
      setSessionFile(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function clearAccount() {
    if (!confirm('Remove the Gmail account and session? Gmail previews will fail until it is set again.')) return;
    await adminFetch('/api/admin/gmail-account', { method: 'DELETE' });
    setAddress('');
    await load();
  }

  const inputClass = 'w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900';

  if (!view) {
    return <div className="min-h-screen flex items-center justify-center"><div className="text-xl">Loading…</div></div>;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Header email={email} />
      <div className="max-w-6xl mx-auto p-4">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Gmail previews</h1>
        <p className="text-gray-600 mb-6 max-w-3xl">
          For a <code>gmail</code> preview the processor sends the submitted email from this account to itself
          (with a unique token in the subject), opens Gmail in a browser using the saved session, finds the
          message by the token, and screenshots how Gmail renders it. Use a dedicated Gmail account.
        </p>

        {error && <div className="mb-4 p-3 bg-red-100 text-red-700 rounded text-sm">{error}</div>}
        {notice && <div className="mb-4 p-3 bg-green-100 text-green-700 rounded text-sm">{notice}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-xl font-semibold text-gray-900 mb-1">1. Account</h2>
            <p className="text-sm text-gray-500 mb-4">
              The dedicated Gmail address. The app password (Google Account → Security → 2-Step Verification → App passwords)
              is optional: with it the test email is sent from this account to itself; without it the system sender
              (the 8examples Gmail) sends it to this address, which renders the same.
            </p>
            <form onSubmit={saveAccount} className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Gmail address</label>
                <input type="email" value={address} onChange={e => setAddress(e.target.value)} required className={inputClass} placeholder="previews@gmail.com" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">App password <span className="text-gray-400 font-normal">(optional{view.hasAppPassword ? ', one is saved' : ''})</span></label>
                <input type="password" value={appPassword} onChange={e => setAppPassword(e.target.value)} className={inputClass} placeholder="xxxx xxxx xxxx xxxx" autoComplete="off" />
              </div>
              <div className="flex gap-3">
                <button type="submit" disabled={busy} className="bg-blue-600 text-white px-5 py-2 rounded-md hover:bg-blue-700 disabled:bg-gray-400">
                  {view.configured ? 'Update account' : 'Save account'}
                </button>
                {view.configured && (
                  <button type="button" onClick={clearAccount} className="text-red-600 hover:text-red-800 text-sm">Remove</button>
                )}
              </div>
            </form>
          </div>

          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-xl font-semibold text-gray-900 mb-1">2. Sign the server in</h2>
            <p className="text-sm text-gray-500 mb-3">
              Gmail&apos;s web UI needs a signed-in browser, and Google ties the session to the IP it was created on.
              So the sign-in happens <strong>on Server14&apos;s own desktop</strong>: run the devops workflow
              <code className="mx-1">gmail-login-email-preview.yml</code> (or the command it wraps) and a Chromium
              window opens on that screen; sign in to {view.address || 'the Gmail account'} there and the processor keeps
              using that browser profile. Repeat whenever a Gmail preview fails with a sign-in error.
            </p>
            <pre className="text-xs bg-gray-900 text-gray-100 rounded p-3 mb-4 overflow-x-auto">{`gh workflow run gmail-login-email-preview.yml -R 8exgh/devops
# a Chromium window opens on the Server14 desktop; sign in there within 15 minutes`}</pre>
            <p className="text-sm text-gray-500 mb-3">
              Fallback only: upload a Playwright storage state captured elsewhere (<code>npm run gmail:login</code> in
              background-processor). It is used when the server has never been signed in.
            </p>
            <form onSubmit={uploadSession} className="space-y-3">
              <input
                type="file"
                accept="application/json,.json"
                onChange={e => setSessionFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-gray-700"
                disabled={!view.configured}
              />
              <button type="submit" disabled={busy || !sessionFile || !view.configured} className="bg-gray-600 text-white px-5 py-2 rounded-md hover:bg-gray-700 disabled:bg-gray-400">
                Upload fallback session
              </button>
              {!view.configured && <p className="text-xs text-gray-400">Save the account first.</p>}
            </form>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow p-6 mt-6">
          <h2 className="text-xl font-semibold text-gray-900 mb-3">Status</h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
            <dt className="text-gray-500">Account</dt>
            <dd className="text-gray-900">{view.configured ? `${view.address} (${view.hasAppPassword ? 'sends from itself' : 'system sender delivers to it'})` : 'not configured'}</dd>
            <dt className="text-gray-500">Fallback session file</dt>
            <dd className="text-gray-900">{view.hasSession ? `uploaded ${formatDate(view.sessionUploadedAt)}` : 'none (server profile is used)'}</dd>
            <dt className="text-gray-500">Last successful Gmail preview</dt>
            <dd className="text-gray-900">{formatDate(view.lastOkAt)}</dd>
            <dt className="text-gray-500">Last error</dt>
            <dd className={view.lastError ? 'text-red-700' : 'text-gray-900'}>
              {view.lastError ? `${view.lastError} (${formatDate(view.lastErrorAt)})` : '—'}
            </dd>
          </dl>
          <p className="text-xs text-gray-400 mt-4">
            If Gmail previews start failing with a sign-in error, the server&apos;s Gmail session has expired: run the <code>gmail-login-email-preview.yml</code> workflow again and sign in through the link it prints.
          </p>
        </div>
      </div>
    </div>
  );
}
