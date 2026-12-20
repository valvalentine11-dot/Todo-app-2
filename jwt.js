const jwt = require('jsonwebtoken');
const cookie = require('cookie');

const COOKIE_NAME = 'token';
const TOKEN_TTL_SECONDS = 60 * 60 * 24; // 1 day

function secret() {
  const s = process.env.JWT_SECRET || process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET (or SESSION_SECRET) must be set in production');
  }
  return 'dev_secret_change_me';
}

function signToken(user) {
  return jwt.sign({ sub: String(user._id), username: user.username }, secret(), {
    expiresIn: TOKEN_TTL_SECONDS
  });
}

// Returns { id, username, exp } or throws if the token is invalid/expired.
function verifyToken(token) {
  const payload = jwt.verify(token, secret());
  return { id: payload.sub, username: payload.username, exp: payload.exp };
}

function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: TOKEN_TTL_SECONDS * 1000
  });
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME);
}

// Works for Express requests and raw http upgrade requests alike.
// Order: Authorization: Bearer <jwt>, then the auth cookie, then ?token=<jwt>.
function tokenFromRequest(req, searchParams) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = cookie.parse(req.headers.cookie || '');
  if (cookies[COOKIE_NAME]) return cookies[COOKIE_NAME];
  return searchParams ? searchParams.get('token') : null;
}

module.exports = {
  COOKIE_NAME,
  signToken,
  verifyToken,
  setAuthCookie,
  clearAuthCookie,
  tokenFromRequest
};
