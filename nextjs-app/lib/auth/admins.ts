// The admin allow-list. Only these addresses can request a sign-in code.
export function adminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS || 'sean@besavvier.com';
  return raw.split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
}

export function isAdminEmail(email: string): boolean {
  return adminEmails().includes(email.trim().toLowerCase());
}
