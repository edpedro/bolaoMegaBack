import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { RequestMeta } from '../common/interfaces/authenticated-user.interface';
import {
  encryptCpf,
  hashCpf,
  isValidCpf,
  normalizeCpf,
} from '../common/utils/cpf.util';
import { parseDurationToMs } from '../common/utils/duration.util';
import { hashOtp, otpMatches } from '../common/utils/otp.util';
import { isUniqueConstraintError } from '../common/utils/prisma-error.util';
import { generateOpaqueToken, sha256 } from '../common/utils/token.util';
import { PrismaService } from '../prisma/prisma.service';
import { CheckCpfDto } from './dto/check-cpf.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { JwtPayload } from './interfaces/jwt-payload.interface';

export interface AuthUserView {
  id: string;
  name: string;
  role: Role;
}

export interface RegisteredUser extends AuthUserView {
  createdAt: Date;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  user: AuthUserView;
}

export interface CpfStatusView {
  registered: boolean;
}

interface LoginCandidate {
  id: string;
  name: string;
  role: Role;
  isActive: boolean;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async register(dto: RegisterDto, meta: RequestMeta): Promise<RegisteredUser> {
    const cpf = normalizeCpf(dto.cpf);
    if (!isValidCpf(cpf)) {
      throw new BadRequestException({
        code: 'INVALID_CPF',
        message: 'CPF invalido',
      });
    }

    const name = dto.name.trim();
    if (name.length < 3) {
      throw new BadRequestException({
        code: 'INVALID_NAME',
        message: 'Nome deve ter pelo menos 3 caracteres',
      });
    }

    const cpfHash = hashCpf(cpf, this.cpfHmacSecret);
    const existing = await this.prisma.user.findUnique({
      where: { cpfHash },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException({
        code: 'CPF_ALREADY_REGISTERED',
        message: 'CPF ja cadastrado',
      });
    }

    const cpfEncrypted = encryptCpf(cpf, this.cpfEncKey);

    try {
      const user = await this.prisma.user.create({
        data: {
          name,
          cpfHash,
          cpfEncrypted,
          role: Role.USER,
        },
        select: { id: true, name: true, role: true, createdAt: true },
      });

      await this.audit.log({
        userId: user.id,
        action: 'USER_REGISTERED',
        entity: 'User',
        entityId: user.id,
        metadata: { role: user.role },
        ...meta,
      });

      return user;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: 'CPF_ALREADY_REGISTERED',
          message: 'CPF ja cadastrado',
        });
      }
      throw error;
    }
  }

  async checkCpf(dto: CheckCpfDto): Promise<CpfStatusView> {
    const cpf = this.assertValidCpf(dto.cpf);
    const user = await this.prisma.user.findUnique({
      where: { cpfHash: hashCpf(cpf, this.cpfHmacSecret) },
      select: { id: true },
    });

    return { registered: user !== null };
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<AuthSession> {
    const cpfHash = hashCpf(normalizeCpf(dto.cpf), this.cpfHmacSecret);

    const user = await this.prisma.user.findUnique({
      where: { cpfHash },
      select: {
        id: true,
        name: true,
        role: true,
        isActive: true,
      },
    });

    if (!user) {
      await this.audit.log({
        action: 'LOGIN_FAILED',
        entity: 'User',
        metadata: { reason: 'USER_NOT_FOUND' },
        ...meta,
      });
      throw this.invalidCredentials();
    }

    if (!user.isActive) {
      await this.audit.log({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entity: 'User',
        entityId: user.id,
        metadata: { reason: 'INACTIVE' },
        ...meta,
      });
      throw new ForbiddenException({
        code: 'USER_INACTIVE',
        message: 'Usuario desativado',
      });
    }

    const tokens = await this.issueTokens(user, meta);

    await this.audit.log({
      userId: user.id,
      action: 'LOGIN_SUCCESS',
      entity: 'User',
      entityId: user.id,
      ...meta,
    });

    return {
      ...tokens,
      user: { id: user.id, name: user.name, role: user.role },
    };
  }

  async refresh(
    rawToken: string | undefined,
    meta: RequestMeta,
  ): Promise<AuthSession> {
    if (!rawToken) throw this.invalidRefreshToken();

    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawToken) },
      include: {
        user: {
          select: { id: true, name: true, role: true, isActive: true },
        },
      },
    });

    if (
      !stored ||
      stored.revokedAt !== null ||
      stored.expiresAt.getTime() <= Date.now() ||
      !stored.user.isActive
    ) {
      throw this.invalidRefreshToken();
    }

    const newRefreshToken = generateOpaqueToken();
    const newExpiresAt = new Date(Date.now() + this.refreshTtlMs);

    await this.prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      if (revoked.count !== 1) {
        throw this.invalidRefreshToken();
      }

      await tx.refreshToken.create({
        data: {
          userId: stored.userId,
          tokenHash: sha256(newRefreshToken),
          expiresAt: newExpiresAt,
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
      });
    });

    const accessToken = await this.signAccessToken({
      id: stored.user.id,
      role: stored.user.role,
    });

    await this.audit.log({
      userId: stored.user.id,
      action: 'TOKEN_REFRESHED',
      entity: 'RefreshToken',
      entityId: stored.id,
      ...meta,
    });

    return {
      accessToken,
      refreshToken: newRefreshToken,
      refreshTokenExpiresAt: newExpiresAt,
      user: {
        id: stored.user.id,
        name: stored.user.name,
        role: stored.user.role,
      },
    };
  }

  async logout(rawToken: string | undefined, meta: RequestMeta): Promise<void> {
    if (!rawToken) return;

    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawToken) },
      select: { id: true, userId: true, revokedAt: true },
    });

    if (!stored || stored.revokedAt !== null) return;

    await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.log({
      userId: stored.userId,
      action: 'LOGOUT',
      entity: 'RefreshToken',
      entityId: stored.id,
      ...meta,
    });
  }

  private async issueTokens(
    user: { id: string; role: Role },
    meta: RequestMeta,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    refreshTokenExpiresAt: Date;
  }> {
    const accessToken = await this.signAccessToken(user);
    const refreshToken = generateOpaqueToken();
    const refreshTokenExpiresAt = new Date(Date.now() + this.refreshTtlMs);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        expiresAt: refreshTokenExpiresAt,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
    });

    return { accessToken, refreshToken, refreshTokenExpiresAt };
  }

  private signAccessToken(user: { id: string; role: Role }): Promise<string> {
    const payload: JwtPayload = {
      sub: user.id,
      role: user.role,
      type: 'access',
    };
    return this.jwt.signAsync(payload);
  }

  private assertValidCpf(value: string): string {
    const cpf = normalizeCpf(value);
    if (!isValidCpf(cpf)) {
      throw new BadRequestException({
        code: 'INVALID_CPF',
        message: 'CPF invalido',
      });
    }
    return cpf;
  }

  private get cpfHmacSecret(): string {
    return this.config.getOrThrow<string>('CPF_HMAC_SECRET');
  }

  private get cpfEncKey(): string {
    return this.config.getOrThrow<string>('CPF_ENC_KEY');
  }

  private get refreshTtlMs(): number {
    return parseDurationToMs(
      this.config.get<string>('JWT_REFRESH_TTL'),
      7 * 86_400_000,
    );
  }

  private invalidCredentials(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'INVALID_CREDENTIALS',
      message: 'CPF invalido',
    });
  }

  private invalidRefreshToken(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'INVALID_REFRESH_TOKEN',
      message: 'Sessao invalida ou expirada',
    });
  }
}
