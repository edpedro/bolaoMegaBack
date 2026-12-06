const REQUIRED_ENV_VARS = [
  'DATABASE_URL',
  'JWT_ACCESS_SECRET',
  'CPF_HMAC_SECRET',
  'CPF_ENC_KEY',
] as const;

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  for (const key of REQUIRED_ENV_VARS) {
    const value = config[key];
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`Variavel de ambiente obrigatoria ausente: ${key}`);
    }
  }

  const cpfKey = Buffer.from(String(config.CPF_ENC_KEY), 'base64');
  if (cpfKey.length !== 32) {
    throw new Error('CPF_ENC_KEY deve ter 32 bytes codificados em base64');
  }

  const accessSecret = String(config.JWT_ACCESS_SECRET);
  if (accessSecret.length < 32) {
    throw new Error('JWT_ACCESS_SECRET deve ter pelo menos 32 caracteres');
  }

  return config;
}
