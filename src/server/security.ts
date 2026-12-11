import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db, insertReturning, updateReturning } from '../db/index.ts';
import { clientAccounts } from '../db/schema.ts';
import { adminFirebaseAuth } from '../lib/firebase-admin.ts';

export const ADMIN_EMAIL = 'connect@tconnect.africa';

// Runtime-only HMAC signing key (env var if provided, otherwise strong ephemeral CSPRNG key)
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

export interface SessionPayload {
  aud: 'client' | 'admin';
  sub: string;
  email: string;
  exp: number;
}

export interface ClientAuthRequest extends Request {
  clientUser?: {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    phoneE164: string | null;
  };
}

export interface AdminAuthRequest extends Request {
  adminUser?: {
    email: string;
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, originalHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

export function timingSafeStringCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function issueSessionToken(aud: 'client' | 'admin', sub: string, email: string): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: SessionPayload = {
    aud,
    sub,
    email,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function verifySessionToken(token: string, expectedAud: 'client' | 'admin'): SessionPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SIGNING_KEY)
      .update(`${header}.${body}`)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(body)) as SessionPayload;
    if (decoded.aud !== expectedAud) return null;
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

// Lightweight in-memory rate limiter for auth routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function authRateLimit(maxRequests = 25, windowMs = 15 * 60 * 1000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.status(429).json({ error: 'Too many authentication attempts. Please try again shortly.' });
      return;
    }
    existing.count += 1;
    next();
  };
}

/**
 * Strictly enforces CLIENT authentication only.
 * Rejects any Admin token so admin and client boundaries can never bleed across.
 */
export async function requireClientAuth(
  req: ClientAuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  // 1. Check native client Bearer session token (strictly aud === 'client')
  const session = verifySessionToken(token, 'client');
  if (session) {
    const clientId = Number(session.sub);
    if (!Number.isInteger(clientId) || clientId <= 0) {
      res.status(401).json({ error: 'Invalid session.' });
      return;
    }
    try {
      const [account] = await db
        .select({
          id: clientAccounts.id,
          email: clientAccounts.email,
          firstName: clientAccounts.firstName,
          lastName: clientAccounts.lastName,
          phoneE164: clientAccounts.phoneE164,
        })
        .from(clientAccounts)
        .where(eq(clientAccounts.id, clientId))
        .limit(1);

      if (!account) {
        res.status(401).json({ error: 'Account no longer exists.' });
        return;
      }
      req.clientUser = account;
      next();
      return;
    } catch (error) {
      console.error('Client auth DB lookup error:', error);
      res.status(500).json({ error: 'Unable to verify session. Please try again.' });
      return;
    }
  }

  // 2. Fallback: verify Firebase ID token for Google Sign-In client accounts
  try {
    const decoded = await adminFirebaseAuth.verifyIdToken(token);
    if (!decoded.email) {
      res.status(401).json({ error: 'Verified email address required.' });
      return;
    }
    const emailLower = decoded.email.toLowerCase();
    // Strictly block admin mailbox from using client Firebase auth to cross boundaries
    if (emailLower === ADMIN_EMAIL) {
      res.status(403).json({ error: 'Staff accounts must sign in through the isolated Admin portal.' });
      return;
    }
    const nameParts = (decoded.name || '').trim().split(/\s+/);
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ');

    const existingRows = await db
      .select()
      .from(clientAccounts)
      .where(eq(clientAccounts.email, emailLower))
      .limit(1);

    let accountRow;
    if (existingRows.length > 0) {
      const updatedRows = await updateReturning(
        clientAccounts,
        { uid: decoded.uid, updatedAt: new Date() },
        eq(clientAccounts.id, existingRows[0].id)
      );
      accountRow = updatedRows[0] ?? existingRows[0];
    } else {
      accountRow = await insertReturning(clientAccounts, {
        uid: decoded.uid,
        email: emailLower,
        firstName,
        lastName,
      });
    }

    req.clientUser = {
      id: accountRow.id,
      email: accountRow.email,
      firstName: accountRow.firstName,
      lastName: accountRow.lastName,
      phoneE164: accountRow.phoneE164,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired client session.' });
  }
}

/**
 * Strictly enforces ADMIN authentication only (connect@tconnect.africa).
 * Rejects all client tokens and Firebase tokens.
 */
export function requireAdminAuth(req: AdminAuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const session = verifySessionToken(token, 'admin');
  if (!session || session.email.toLowerCase() !== ADMIN_EMAIL) {
    res.status(401).json({ error: 'Invalid or expired admin session.' });
    return;
  }

  req.adminUser = { email: session.email };
  next();
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  // Neutralize CSV formula injection (Excel/Sheets)
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}
