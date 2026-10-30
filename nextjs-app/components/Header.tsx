'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SITE_NAME } from '@/lib/site';

export function Header({ email }: { email?: string }) {
  const router = useRouter();

  function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('email');
    router.push('/');
  }

  return (
    <header className="bg-white border-b border-gray-200 px-4 py-3">
      <div className="max-w-6xl mx-auto flex justify-between items-center">
        <Link href="/admin" className="flex items-center gap-2">
          <img src="/logo.svg" alt="" className="h-7 w-7" />
          <span className="text-lg font-semibold text-gray-900">{SITE_NAME}</span>
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/admin" className="text-gray-700 hover:text-gray-900">API keys</Link>
          <Link href="/admin/emails" className="text-gray-700 hover:text-gray-900">Submissions</Link>
          <Link href="/admin/gmail" className="text-gray-700 hover:text-gray-900">Gmail</Link>
          {email && <span className="text-gray-400 hidden sm:inline">{email}</span>}
          <button onClick={logout} className="text-gray-600 hover:text-gray-900">Sign out</button>
        </nav>
      </div>
    </header>
  );
}
