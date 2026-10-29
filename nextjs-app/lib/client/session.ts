'use client';

// Browser-side helpers for the admin pages: the JWT lives in localStorage,
// like the reference apps.
export function getToken(): string | null {
  try {
    return localStorage.getItem('token');
  } catch {
    return null;
  }
}

export function getSessionEmail(): string {
  try {
    return localStorage.getItem('email') || '';
  } catch {
    return '';
  }
}

export async function adminFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}
