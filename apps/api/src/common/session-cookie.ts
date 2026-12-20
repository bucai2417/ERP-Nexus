import { config } from '../config';

export const sessionCookieOptions = {
  httpOnly: true,
  secure: config.security.secureCookies,
  sameSite: 'lax' as const,
  path: '/',
};
