'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SITE_NAME } from '@/lib/site';
import { getToken } from '@/lib/client/session';

// Admin sign in: request a 6-digit code by email, then enter it.
export default function Home() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const router = useRouter();

  useEffect(() => {
    if (getToken()) router.push('/admin');
  }, [router]);

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/auth/request-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Could not send the code');
        return;
      }
      setNotice(data.message || 'Check your inbox for the code');
      setStep('code');
    } catch (err: any) {
      setError(err.message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/auth/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code })
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Invalid code');
        return;
      }
      localStorage.setItem('token', data.token);
      localStorage.setItem('email', data.email);
      router.push('/admin');
    } catch (err: any) {
      setError(err.message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  }

  const inputClass = 'w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900';
  const buttonClass = 'w-full bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:bg-gray-400';

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8">
        <img src="/logo.svg" alt={SITE_NAME} className="mx-auto mb-4 h-16 w-16" />
        <h1 className="text-3xl font-bold text-center mb-2 text-gray-800">{SITE_NAME}</h1>
        <p className="text-center text-sm text-gray-500 mb-8">Admin sign in</p>

        {step === 'email' ? (
          <form onSubmit={requestCode} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <input id="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoFocus className={inputClass} />
            </div>
            {error && <div className="p-3 bg-red-100 text-red-700 rounded text-sm">{error}</div>}
            <button type="submit" disabled={loading} className={buttonClass}>
              {loading ? 'Sending…' : 'Email me a code'}
            </button>
          </form>
        ) : (
          <form onSubmit={verifyCode} className="space-y-4">
            {notice && <div className="p-3 bg-blue-50 text-blue-800 rounded text-sm">{notice}</div>}
            <div>
              <label htmlFor="code" className="block text-sm font-medium text-gray-700 mb-1">6-digit code sent to {email}</label>
              <input
                id="code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                required
                autoFocus
                className={`${inputClass} tracking-[0.5em] text-center text-xl font-mono`}
              />
            </div>
            {error && <div className="p-3 bg-red-100 text-red-700 rounded text-sm">{error}</div>}
            <button type="submit" disabled={loading || code.length !== 6} className={buttonClass}>
              {loading ? 'Checking…' : 'Sign in'}
            </button>
            <button type="button" onClick={() => { setStep('email'); setCode(''); setError(''); }} className="w-full text-sm text-gray-500 hover:text-gray-700">
              Use a different address or resend
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
