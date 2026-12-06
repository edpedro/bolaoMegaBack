import { createHmac, randomInt, timingSafeEqual } from 'crypto';

export const OTP_CODE_LENGTH = 6;

export function generateOtpCode(): string {
  return randomInt(0, 10 ** OTP_CODE_LENGTH)
    .toString()
    .padStart(OTP_CODE_LENGTH, '0');
}

export function hashOtp(userId: string, code: string, secret: string): string {
  if (!secret) {
    throw new Error('OTP_HMAC_SECRET nao configurado');
  }
  return createHmac('sha256', secret)
    .update(`${userId}:${code}`)
    .digest('hex');
}

export function otpMatches(
  userId: string,
  code: string,
  expectedHash: string,
  secret: string,
): boolean {
  const candidate = Buffer.from(hashOtp(userId, code, secret), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');

  if (candidate.length !== expected.length) return false;

  return timingSafeEqual(candidate, expected);
}
