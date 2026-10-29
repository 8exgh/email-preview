'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/Header';
import { adminFetch, getSessionEmail, getToken } from '@/lib/client/session';

interface ApiKey {
  id: string;
  prefix: string;
  description: string;
  createdBy: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

function formatDate(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function AdminApiKeys() {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [newKey, setNewKey] = useState<{ key: string; description: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState('');
  const router = useRouter();

  const loadKeys = useCallback(async () => {
    const response = await adminFetch('/api/admin/api-keys');
    if (response.status === 401) {
      localStorage.removeItem('token');
      router.push('/');
      return;
    }
    if (response.ok) {
      const data = await response.json();
      setKeys(data.keys);
    }
    setLoading(false);
  }, [router]);

  useEffect(() => {
    if (!getToken()) {
      router.push('/');
      return;
    }
    setEmail(getSessionEmail());
    loadKeys();
  }, [router, loadKeys]);

  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError('');
    setNewKey(null);
    setCopied(false);
    try {
      const response = await adminFetch('/api/admin/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description })
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Could not create the key');
        return;
      }
      setNewKey({ key: data.key, description: data.description });
      setDescription('');
      await loadKeys();
    } finally {
      setCreating(false);
    }
  }

  async function revoke(key: ApiKey) {
    if (!confirm(`Revoke "${key.description}" (${key.prefix}…)? Clients using it will get 401 immediately.`)) return;
    const response = await adminFetch(`/api/admin/api-keys/${key.id}/revoke`, { method: 'POST' });
    if (!response.ok) {
      const data = await response.json();
      setError(data.error || 'Could not revoke the key');
    }
    await loadKeys();
  }

  async function copyKey() {
    if (!newKey) return;
    try {
      await navigator.clipboard.writeText(newKey.key);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center"><div className="text-xl">Loading…</div></div>;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Header email={email} />
      <div className="max-w-6xl mx-auto p-4">
        <h1 className="text-3xl font-bold text-gray-900 mb-6">API keys</h1>

        <div className="bg-white rounded-lg shadow p-6 mb-8">
          <h2 className="text-xl font-semibold text-gray-900 mb-1">Create a key</h2>
          <p className="text-sm text-gray-500 mb-4">Describe what the key is for (which client, which integration). The key is shown once.</p>
          <form onSubmit={createKey} className="flex flex-col sm:flex-row gap-3">
            <input
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="e.g. Studio Email staging renderer"
              required
              maxLength={200}
              className="flex-1 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900"
            />
            <button type="submit" disabled={creating} className="bg-blue-600 text-white px-6 py-2 rounded-md hover:bg-blue-700 disabled:bg-gray-400">
              {creating ? 'Creating…' : 'Create key'}
            </button>
          </form>
          {error && <div className="mt-4 p-3 bg-red-100 text-red-700 rounded text-sm">{error}</div>}
          {newKey && (
            <div className="mt-4 p-4 bg-green-50 border border-green-200 rounded">
              <p className="text-sm text-green-800 mb-2">Key for <strong>{newKey.description}</strong>. Copy it now; it will not be shown again.</p>
              <div className="flex flex-col sm:flex-row gap-2 items-stretch">
                <code className="flex-1 px-3 py-2 bg-white border border-green-200 rounded font-mono text-sm break-all text-gray-900">{newKey.key}</code>
                <button onClick={copyKey} className="bg-green-600 text-white px-4 py-2 rounded-md hover:bg-green-700 text-sm">
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                {['Key', 'Description', 'Created', 'Last used', 'Status', ''].map(h => (
                  <th key={h} className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {keys.length === 0 ? (
                <tr><td colSpan={6} className="px-6 py-4 text-center text-gray-500">No API keys yet.</td></tr>
              ) : keys.map(key => (
                <tr key={key.id} className={key.revokedAt ? 'bg-gray-50 text-gray-400' : 'hover:bg-gray-50'}>
                  <td className="px-6 py-4 whitespace-nowrap font-mono text-sm">{key.prefix}…</td>
                  <td className="px-6 py-4 text-sm text-gray-900">{key.description}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatDate(key.createdAt)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatDate(key.lastUsedAt)}</td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {key.revokedAt
                      ? <span className="px-2 py-0.5 inline-flex text-xs font-semibold rounded-full bg-red-100 text-red-800">revoked {formatDate(key.revokedAt)}</span>
                      : <span className="px-2 py-0.5 inline-flex text-xs font-semibold rounded-full bg-green-100 text-green-800">active</span>}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-right">
                    {!key.revokedAt && (
                      <button onClick={() => revoke(key)} className="text-red-600 hover:text-red-800">Revoke</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
