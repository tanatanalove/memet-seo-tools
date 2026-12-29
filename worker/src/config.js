export const API_VERSION = '1.0.0';
export const SERVICE_NAME = 'memet-seo-api';

export const SESSION_COOKIE_NAME = 'memet_seo_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours
export const OAUTH_STATE_TTL_SECONDS = 60 * 10; // 10 minutes

export const PBKDF2_ITERATIONS = 100_000; // Cloudflare Workers Web Crypto maximum
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const LOGIN_RATE_LIMIT_WINDOW_SECONDS = 60 * 15; // 15 minutes
export const LOGIN_MAX_FAILS_PER_USER_IP = 5;
export const LOGIN_MAX_FAILS_PER_IP = 15;

export const MAX_PROJECTS_PER_USER = 50;
export const MAX_ACTIVITY_ENTRIES = 25;

export const GSC_SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly'];
export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GSC_API_BASE = 'https://www.googleapis.com/webmasters/v3';

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Pragma': 'no-cache',
};
