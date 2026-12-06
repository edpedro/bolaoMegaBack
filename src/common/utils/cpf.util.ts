import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'crypto';

const AES_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

export function normalizeCpf(value: string): string {
  return (value ?? '').replace(/\D+/g, '');
}

export function isValidCpf(value: string): boolean {
  const cpf = normalizeCpf(value);
  if (cpf.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  const digits = cpf.split('').map(Number);

  const calculateDigit = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) {
      sum += digits[i] * (length + 1 - i);
    }
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };

  return calculateDigit(9) === digits[9] && calculateDigit(10) === digits[10];
}

export function hashCpf(cpf: string, hmacSecret: string): string {
  if (!hmacSecret) {
    throw new Error('CPF_HMAC_SECRET nao configurado');
  }
  return createHmac('sha256', hmacSecret).update(normalizeCpf(cpf)).digest('hex');
}

function aesKey(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64, 'base64');
  if (key.length !== 32) {
    throw new Error('CPF_ENC_KEY deve ter 32 bytes codificados em base64');
  }
  return key;
}

export function encryptCpf(cpf: string, keyBase64: string): string {
  const key = aesKey(keyBase64);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(AES_ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(normalizeCpf(cpf), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptCpf(payload: string, keyBase64: string): string {
  const key = aesKey(keyBase64);
  const [ivBase64, tagBase64, dataBase64] = payload.split(':');
  if (!ivBase64 || !tagBase64 || !dataBase64) {
    throw new Error('Payload de CPF criptografado invalido');
  }
  const decipher = createDecipheriv(AES_ALGORITHM, key, Buffer.from(ivBase64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagBase64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataBase64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskCpf(value: string): string {
  const cpf = normalizeCpf(value);
  if (cpf.length !== 11) return '***.***.***-**';
  return `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`;
}
