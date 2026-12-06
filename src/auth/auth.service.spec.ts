import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { RequestMeta } from '../common/interfaces/authenticated-user.interface';
import { sha256 } from '../common/utils/token.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

const VALID_CPF = '11144477735';
const TEST_ENC_KEY = Buffer.alloc(32, 7).toString('base64');
const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };

interface PrismaMock {
  user: {
    findUnique: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
  };
  refreshToken: {
    findUnique: jest.Mock;
    create: jest.Mock;
    updateMany: jest.Mock;
  };
  $transaction: jest.Mock;
}

function createPrismaMock(): PrismaMock {
  const prisma: PrismaMock = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    refreshToken: {
      findUnique: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  prisma.$transaction.mockImplementation(
    (arg: unknown): Promise<unknown> => {
      if (typeof arg === 'function') {
        return (arg as (tx: PrismaMock) => Promise<unknown>)(prisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    },
  );

  return prisma;
}

function createConfigMock(): ConfigService {
  const values: Record<string, string> = {
    CPF_HMAC_SECRET: 'test-hmac-secret',
    CPF_ENC_KEY: TEST_ENC_KEY,
    JWT_REFRESH_TTL: '30d',
  };

  return {
    getOrThrow: jest.fn((key: string) => {
      const value = values[key];
      if (value === undefined) throw new Error(`Missing config ${key}`);
      return value;
    }),
    get: jest.fn((key: string, defaultValue?: string) =>
      values[key] !== undefined ? values[key] : defaultValue,
    ),
  } as unknown as ConfigService;
}

describe('AuthService', () => {
  let prisma: PrismaMock;
  let jwt: { signAsync: jest.Mock };
  let audit: { log: jest.Mock };
  let service: AuthService;

  beforeEach(() => {
    prisma = createPrismaMock();
    jwt = { signAsync: jest.fn().mockResolvedValue('access-token') };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwt as unknown as JwtService,
      createConfigMock(),
      audit as unknown as AuditService,
    );
  });

  describe('register', () => {
    it('cria participante com perfil USER quando o CPF e valido', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const createdAt = new Date();
      prisma.user.create.mockResolvedValue({
        id: 'user-1',
        name: 'Maria Silva',
        role: Role.USER,
        createdAt,
      });

      const result = await service.register(
        { name: ' Maria Silva ', cpf: '111.444.777-35' },
        META,
      );

      expect(result).toEqual({
        id: 'user-1',
        name: 'Maria Silva',
        role: Role.USER,
        createdAt,
      });
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Maria Silva',
            role: Role.USER,
          }),
        }),
      );
      expect(prisma.user.create.mock.calls[0][0].data.cpfHash).toHaveLength(64);
      expect(
        prisma.user.create.mock.calls[0][0].data.cpfEncrypted,
      ).not.toContain(VALID_CPF);
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'USER_REGISTERED' }),
      );
    });

    it('rejeita CPF invalido', async () => {
      await expect(
        service.register(
          { name: 'Maria', cpf: '111.444.777-34' },
          META,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        response: { code: 'INVALID_CPF' },
      });
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('rejeita CPF ja cadastrado', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'existing' });

      await expect(
        service.register(
          { name: 'Maria', cpf: VALID_CPF },
          META,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        response: { code: 'CPF_ALREADY_REGISTERED' },
      });
    });
  });

  describe('login', () => {
    const baseUser = {
      id: 'user-1',
      name: 'Maria',
      role: Role.USER,
      isActive: true,
    };

    it('rejeita CPF desconhecido sem revelar a causa', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login({ cpf: VALID_CPF }, META),
      ).rejects.toMatchObject({
        status: HttpStatus.UNAUTHORIZED,
        response: { code: 'INVALID_CREDENTIALS' },
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'LOGIN_FAILED',
          metadata: { reason: 'USER_NOT_FOUND' },
        }),
      );
    });

    it('bloqueia login de usuario inativo', async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...baseUser,
        isActive: false,
      });

      await expect(
        service.login({ cpf: VALID_CPF }, META),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        response: { code: 'USER_INACTIVE' },
      });
    });

    it('emite sessao no login valido', async () => {
      prisma.user.findUnique.mockResolvedValue(baseUser);
      prisma.refreshToken.create.mockResolvedValue({});

      const session = await service.login(
        { cpf: '111.444.777-35' },
        META,
      );

      expect(session.accessToken).toBe('access-token');
      expect(session.refreshToken).toEqual(expect.any(String));
      expect(session.refreshToken.length).toBeGreaterThanOrEqual(64);
      expect(session.user).toEqual({
        id: 'user-1',
        name: 'Maria',
        role: Role.USER,
      });
      expect(prisma.refreshToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-1',
            tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/) as string,
          }),
        }),
      );
    });
  });

  describe('refresh', () => {
    it('exige o refresh token', async () => {
      await expect(service.refresh(undefined, META)).rejects.toMatchObject({
        status: HttpStatus.UNAUTHORIZED,
        response: { code: 'INVALID_REFRESH_TOKEN' },
      });
    });

    it('rotaciona um refresh token valido', async () => {
      const rawToken = 'refresh-token-original';
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'refresh-1',
        userId: 'user-1',
        tokenHash: sha256(rawToken),
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'user-1',
          name: 'Maria',
          role: Role.USER,
          isActive: true,
        },
      });
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      prisma.refreshToken.create.mockResolvedValue({});

      const session = await service.refresh(rawToken, META);

      expect(session.accessToken).toBe('access-token');
      expect(session.refreshToken).not.toBe(rawToken);
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'refresh-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) as Date },
      });
      expect(prisma.refreshToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-1',
            tokenHash: sha256(session.refreshToken),
          }),
        }),
      );
    });

    it('rejeita refresh token revogado', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'refresh-1',
        userId: 'user-1',
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
        user: { id: 'user-1', name: 'Maria', role: Role.USER, isActive: true },
      });

      await expect(service.refresh('revoked', META)).rejects.toMatchObject({
        status: HttpStatus.UNAUTHORIZED,
        response: { code: 'INVALID_REFRESH_TOKEN' },
      });
    });
  });

  describe('logout', () => {
    it('revoga o refresh token e audita', async () => {
      const rawToken = 'refresh-token';
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'refresh-1',
        userId: 'user-1',
        revokedAt: null,
      });
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });

      await service.logout(rawToken, META);

      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'refresh-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) as Date },
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'LOGOUT' }),
      );
    });

    it('ignora logout sem token', async () => {
      await service.logout(undefined, META);
      expect(prisma.refreshToken.findUnique).not.toHaveBeenCalled();
    });
  });
});
