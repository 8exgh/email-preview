import jwt from 'jsonwebtoken';

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not defined');
  }
  return secret;
}

function getJwtExpiration(): string {
  return process.env.JWT_EXPIRATION || '7d';
}

export interface AdminTokenPayload {
  sub: string;      // admin email
  role: 'admin';
  exp?: number;
}

export function signAdminToken(email: string): string {
  return (jwt.sign as any)({ sub: email, role: 'admin' }, getJwtSecret(), {
    expiresIn: getJwtExpiration()
  });
}

export function verifyAdminToken(token: string): AdminTokenPayload | null {
  try {
    const payload = jwt.verify(token, getJwtSecret()) as AdminTokenPayload;
    return payload && payload.role === 'admin' && typeof payload.sub === 'string' ? payload : null;
  } catch {
    return null;
  }
}
