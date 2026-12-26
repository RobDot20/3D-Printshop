import crypto from 'node:crypto';

export const ADMIN_COOKIE_NAME = 'printshop_admin_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function getAdminPassword() {
  const pw = process.env.ADMIN_PASSWORD;
  return typeof pw === 'string' && pw.length > 0 ? pw : null;
}

function getSessionSecret() {
  const explicit = process.env.ADMIN_SESSION_SECRET;
  if (typeof explicit === 'string' && explicit.length > 0) {
    return explicit;
  }
  const pw = getAdminPassword();
  if (!pw) {
    return null;
  }
  return crypto.createHash('sha256').update(`printshop-admin:${pw}`).digest('hex');
}

function sha256Buffer(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

export function isAdminConfigured() {
  return Boolean(getAdminPassword());
}

/**
 * Constant-time check against ADMIN_PASSWORD.
 */
export function verifyAdminPassword(candidate) {
  const configured = getAdminPassword();
  if (!configured || typeof candidate !== 'string' || candidate.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(sha256Buffer(candidate), sha256Buffer(configured));
}

function signToken(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

export function createAdminSessionToken() {
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error('ADMIN_PASSWORD is not configured.');
  }
  const now = Date.now();
  const payload = {
    role: 'admin',
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signToken(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function verifyAdminSessionToken(token) {
  if (!token || typeof token !== 'string') return false;
  const secret = getSessionSecret();
  if (!secret) return false;

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) {
    return false;
  }

  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payloadB64 || !sig) return false;

  const expectedSig = signToken(payloadB64, secret);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) {
    return false;
  }
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (payload.role !== 'admin') return false;
    if (typeof payload.exp !== 'number' || Date.now() >= payload.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function getCookieOptions(req) {
  const isHttps = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS,
    secure: isHttps,
  };
}

export function requireAdmin(req, res, next) {
  const token = req.cookies?.[ADMIN_COOKIE_NAME];
  if (!verifyAdminSessionToken(token)) {
    return res.status(401).json({ error: 'Autentificare administrator necesară.' });
  }
  return next();
}
