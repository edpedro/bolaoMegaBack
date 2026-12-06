import {
  decryptCpf,
  encryptCpf,
  hashCpf,
  isValidCpf,
  maskCpf,
  normalizeCpf,
} from './cpf.util';

const TEST_KEY = Buffer.alloc(32, 7).toString('base64');
const TEST_HMAC = 'test-hmac-secret';
const VALID_CPF = '11144477735';

describe('cpf.util', () => {
  it('normaliza CPF removendo pontuacao', () => {
    expect(normalizeCpf('111.444.777-35')).toBe(VALID_CPF);
    expect(normalizeCpf(' 111 444 777 35 ')).toBe(VALID_CPF);
  });

  it('valida CPF matematicamente', () => {
    expect(isValidCpf(VALID_CPF)).toBe(true);
    expect(isValidCpf('111.444.777-35')).toBe(true);
    expect(isValidCpf('111.444.777-34')).toBe(false);
    expect(isValidCpf('11111111111')).toBe(false);
    expect(isValidCpf('123')).toBe(false);
  });

  it('gera HMAC deterministico e sem o CPF em texto puro', () => {
    const first = hashCpf(VALID_CPF, TEST_HMAC);
    const second = hashCpf('111.444.777-35', TEST_HMAC);
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
    expect(first).not.toContain(VALID_CPF);
  });

  it('criptografa e descriptografa o CPF com AES-256-GCM', () => {
    const encrypted = encryptCpf(VALID_CPF, TEST_KEY);
    expect(encrypted.split(':')).toHaveLength(3);
    expect(encrypted).not.toContain(VALID_CPF);
    expect(decryptCpf(encrypted, TEST_KEY)).toBe(VALID_CPF);
  });

  it('rejeita payload adulterado', () => {
    const encrypted = encryptCpf(VALID_CPF, TEST_KEY);
    const [iv, tag, data] = encrypted.split(':');
    const tampered = `${iv}:${tag}:${data.slice(0, -4)}AAAA`;
    expect(() => decryptCpf(tampered, TEST_KEY)).toThrow();
  });

  it('mascara o CPF', () => {
    expect(maskCpf(VALID_CPF)).toBe('***.444.777-**');
    expect(maskCpf('123')).toBe('***.***.***-**');
  });
});
