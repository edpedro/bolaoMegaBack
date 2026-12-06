import { PrismaClient, Role } from '@prisma/client';
import * as argon2 from 'argon2';
import {
  encryptCpf,
  hashCpf,
  isValidCpf,
  normalizeCpf,
} from '../src/common/utils/cpf.util';

const prisma = new PrismaClient();

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value || value.trim().length === 0) {
    throw new Error(`Variavel de ambiente obrigatoria ausente no seed: ${key}`);
  }
  return value;
}

async function seedAdmin(): Promise<void> {
  const cpf = normalizeCpf(process.env.SEED_ADMIN_CPF ?? '');
  if (!isValidCpf(cpf)) {
    throw new Error('SEED_ADMIN_CPF ausente ou invalido');
  }

  const name = (process.env.SEED_ADMIN_NAME ?? 'Administrador').trim();
  const password = process.env.SEED_ADMIN_PASSWORD ?? '';
  if (password.length < 8) {
    throw new Error('SEED_ADMIN_PASSWORD deve ter pelo menos 8 caracteres');
  }

  const cpfHash = hashCpf(cpf, requireEnv('CPF_HMAC_SECRET'));
  const cpfEncrypted = encryptCpf(cpf, requireEnv('CPF_ENC_KEY'));
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

  const admin = await prisma.user.upsert({
    where: { cpfHash },
    update: { role: Role.ADMIN },
    create: {
      name,
      cpfHash,
      cpfEncrypted,
      passwordHash,
      role: Role.ADMIN,
    },
    select: { id: true, name: true, role: true },
  });

  console.log(`Admin garantido: ${admin.name} (${admin.role}) - id ${admin.id}`);
}

async function seedBolaoSettings(): Promise<void> {
  const parsed = Number(process.env.INITIAL_CONTEST_NUMBER ?? '');
  const currentContestNumber = Number.isInteger(parsed) && parsed > 0 ? parsed : null;

  await prisma.bolaoSettings.upsert({
    where: { id: 'singleton' },
    update: {},
    create: { id: 'singleton', currentContestNumber },
  });

  console.log(`BolaoSettings: concurso atual = ${currentContestNumber ?? 'nao configurado'}`);
}

async function seedPaymentSettings(): Promise<void> {
  const amountCents = Number(process.env.PIX_DEFAULT_AMOUNT_CENTS ?? '1200');

  await prisma.paymentSettings.upsert({
    where: { id: 'singleton' },
    update: {},
    create: {
      id: 'singleton',
      pixKey: process.env.PIX_KEY ?? 'CHAVE_PIX_NAO_CONFIGURADA',
      receiverName: process.env.PIX_RECEIVER_NAME ?? 'BOLAO DOS AMIGOS',
      receiverCity: process.env.PIX_RECEIVER_CITY ?? 'SAO PAULO',
      pixCopyPaste: process.env.PIX_COPY_PASTE ?? '',
      amountCents: Number.isInteger(amountCents) && amountCents > 0 ? amountCents : 1200,
    },
  });

  console.log('PaymentSettings: configuracao inicial garantida');
}

async function seedNumberStatistics(): Promise<void> {
  await prisma.numberStatistics.createMany({
    data: Array.from({ length: 60 }, (_, index) => ({ number: index + 1 })),
    skipDuplicates: true,
  });

  console.log('NumberStatistics: 60 numeros garantidos');
}

async function main(): Promise<void> {
  await seedAdmin();
  await seedBolaoSettings();
  await seedPaymentSettings();
  await seedNumberStatistics();
}

main()
  .catch((error: unknown) => {
    console.error('Falha ao executar o seed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
