import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { CampaignPlan } from '../shared/types.js';

// Process-local fallback secret ensures HMAC signing works immediately with zero config.
// Set PLAN_SIGNING_SECRET in production to keep signatures valid across restarts / replicas.
const FALLBACK_SIGNING_SECRET = randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.PLAN_SIGNING_SECRET?.trim() || FALLBACK_SIGNING_SECRET;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => k !== 'planSignature' && obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function signPlanPayload(plan: CampaignPlan): string {
  const payload = stableStringify(plan);
  return createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
}

export function attachPlanSignature(plan: CampaignPlan): CampaignPlan {
  const { planSignature: _ignored, ...clean } = plan;
  const sig = signPlanPayload(clean as CampaignPlan);
  return { ...(clean as CampaignPlan), planSignature: sig };
}

export function verifyPlanSignature(plan: CampaignPlan): boolean {
  if (!plan || typeof plan !== 'object' || typeof plan.planSignature !== 'string' || !plan.planSignature) {
    return false;
  }
  const expected = signPlanPayload(plan);
  const actualBuf = Buffer.from(plan.planSignature, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

// Redact accidental email addresses or phone numbers before forwarding manager text to external LLMs.
export function scrubPiiForLlm(text: string): string {
  return String(text || '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,5}\)[\s-]?)?(?:\d{2,5}[\s-]){1,3}\d{3,5}\b/g, (match) => {
      const digits = match.replace(/\D/g, '');
      if (digits.length >= 10) {
        return '[redacted-phone]';
      }
      return match;
    })
    .replace(/\b[6-9]\d{9}\b/g, (match) => (match.endsWith('00000') ? match : '[redacted-phone]'));
}

// Security headers tuned for React/Vite + Google Fonts + PDF/CSV blob downloads.
export function securityHeadersMiddleware(isProd: boolean) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

    const scriptSrc = isProd ? "'self'" : "'self' 'unsafe-inline' 'unsafe-eval'";
    const connectSrc = isProd ? "'self'" : "'self' ws: wss:";
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        `script-src ${scriptSrc}`,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob:",
        `connect-src ${connectSrc}`,
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')
    );

    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}

// Reject cross-site state-changing requests (basic CSRF defense without requiring cookies or login).
export function sameOriginGuard(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  const origin = req.headers.origin;
  if (!origin) {
    return next(); // Allow non-browser API clients (curl, CI, server tests)
  }
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((o) => o.trim().toLowerCase())
      .filter(Boolean);

    if (originHost === requestHost || allowedOrigins.includes(origin.toLowerCase())) {
      return next();
    }
    return res.status(403).json({ error: 'Cross-origin request blocked.' });
  } catch {
    return res.status(403).json({ error: 'Invalid request origin.' });
  }
}

interface RateBucket {
  hits: number[];
}

export function createRateLimiter(opts: { name: string; windowMs: number; max: number }) {
  const buckets = new Map<string, RateBucket>();
  let lastPrune = Date.now();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    // Periodic pruning avoids unbounded memory growth across many client IPs.
    if (now - lastPrune > opts.windowMs) {
      for (const [key, bucket] of buckets) {
        bucket.hits = bucket.hits.filter((ts) => now - ts < opts.windowMs);
        if (bucket.hits.length === 0) buckets.delete(key);
      }
      lastPrune = now;
    }

    const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
    const bucket = buckets.get(clientKey) || { hits: [] };
    bucket.hits = bucket.hits.filter((ts) => now - ts < opts.windowMs);

    if (bucket.hits.length >= opts.max) {
      const oldest = bucket.hits[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((opts.windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Too many requests on ${opts.name}. Please wait ${retryAfterSec}s and try again.`,
      });
    }

    bucket.hits.push(now);
    buckets.set(clientKey, bucket);
    next();
  };
}

// Optional admin token guard for shared dataset mutation routes.
// When ADMIN_API_TOKEN is NOT set, judges and demo users retain full access with zero login wall.
export function requireOptionalAdminToken(req: Request, res: Response, next: NextFunction) {
  const configured = process.env.ADMIN_API_TOKEN?.trim();
  if (!configured) {
    return next();
  }
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const provided = bearer || String(req.headers['x-admin-token'] || '').trim();

  if (!provided) {
    return res.status(401).json({ error: 'Admin token required for shared dataset modifications.' });
  }
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(configured, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return res.status(403).json({ error: 'Invalid admin token.' });
  }
  next();
}
