'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/Header';
import { StatusBadge } from '@/components/StatusBadge';
import { adminFetch, getSessionEmail, getToken } from '@/lib/client/session';

type Device = 'iphone' | 'android' | 'gmail' | 'outlook';
const DEVICES: Device[] = ['iphone', 'android', 'gmail', 'outlook'];
const LABELS: Record<Device, string> = { iphone: 'iPhone', android: 'Android', gmail: 'Gmail', outlook: 'Outlook' };

interface ListedEmail {
  emailId: string;
  apiKey: string;
  status: string;
  fileName: string;
  submittedAt: number;
  devices: Device[];
  previews: Partial<Record<Device, { status: string; attempts: number }>>;
}

export default function AdminEmails() {
  const [emails, setEmails] = useState<ListedEmail[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [open, setOpen] = useState<{ emailId: string; device: Device; url: string } | null>(null);
  const router = useRouter();

  const load = useCallback(async () => {
    const response = await adminFetch('/api/admin/emails');
    if (response.status === 401) {
      localStorage.removeItem('token');
      router.push('/');
      return;
    }
    if (response.ok) {
      const data = await response.json();
      setEmails(data.emails);
    }
    setLoading(false);
  }, [router]);

  useEffect(() => {
    if (!getToken()) {
      router.push('/');
      return;
    }
    setEmail(getSessionEmail());
    load();
    const timer = setInterval(load, 5000); // previews move submitted -> processing -> ready within seconds
    return () => clearInterval(timer);
  }, [router, load]);

  // The download endpoint needs the admin token, so fetch it and show a blob URL
  async function view(emailId: string, device: Device) {
    const response = await adminFetch(`/api/previews/${emailId}/${device}?inline=1`);
    if (!response.ok) return;
    const blob = await response.blob();
    if (open) URL.revokeObjectURL(open.url);
    setOpen({ emailId, device, url: URL.createObjectURL(blob) });
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center"><div className="text-xl">Loading…</div></div>;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Header email={email} />
      <div className="max-w-6xl mx-auto p-4">
        <h1 className="text-3xl font-bold text-gray-900 mb-6">Submissions</h1>

        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                {['Email', 'API key', 'Submitted', 'Overall', 'iPhone', 'Android', 'Gmail', 'Outlook'].map(h => (
                  <th key={h} className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {emails.length === 0 ? (
                <tr><td colSpan={8} className="px-6 py-4 text-center text-gray-500">Nothing submitted yet.</td></tr>
              ) : emails.map(e => (
                <tr key={e.emailId} className="hover:bg-gray-50">
                  <td className="px-6 py-4 text-sm">
                    <div className="text-gray-900">{e.fileName}</div>
                    <div className="font-mono text-xs text-gray-400">{e.emailId}</div>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-700">{e.apiKey}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    {new Date(e.submittedAt).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap"><StatusBadge status={e.status} /></td>
                  {DEVICES.map(device => {
                    const p = e.previews[device];
                    return (
                      <td key={device} className="px-6 py-4 whitespace-nowrap text-sm">
                        {!p ? (
                          <span className="text-xs text-gray-300">not requested</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <StatusBadge status={p.status} />
                            {p.status === 'ready' && (
                              <button onClick={() => view(e.emailId, device)} className="text-blue-600 hover:text-blue-800">View</button>
                            )}
                            {p.attempts > 1 && p.status !== 'ready' && (
                              <span className="text-xs text-gray-400">attempt {p.attempts}</span>
                            )}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {open && (
          <div className="fixed inset-0 bg-black/60 flex items-start justify-center p-4 overflow-auto" onClick={() => setOpen(null)}>
            <div className={`bg-white rounded-lg shadow-xl w-full ${open.device === 'gmail' || open.device === 'outlook' ? 'max-w-4xl' : 'max-w-md'}`} onClick={e => e.stopPropagation()}>
              <div className="flex justify-between items-center px-4 py-3 border-b">
                <div className="text-sm text-gray-700">{LABELS[open.device]} preview</div>
                <div className="flex gap-3 text-sm">
                  <a href={open.url} download={`${open.emailId}-${open.device}.png`} className="text-blue-600 hover:text-blue-800">Download</a>
                  <button onClick={() => setOpen(null)} className="text-gray-500 hover:text-gray-800">Close</button>
                </div>
              </div>
              <div className="p-4 bg-gray-100 max-h-[80vh] overflow-auto">
                <img src={open.url} alt={`${LABELS[open.device]} preview`} className="mx-auto shadow border border-gray-300" style={{ width: '100%', height: 'auto' }} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
