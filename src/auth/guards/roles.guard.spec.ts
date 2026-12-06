import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { RolesGuard } from './roles.guard';

function createContext(user?: AuthenticatedUser): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function createGuard(requiredRoles: Role[] | undefined): RolesGuard {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(requiredRoles),
  } as unknown as Reflector;
  return new RolesGuard(reflector);
}

const USER: AuthenticatedUser = {
  id: 'user-1',
  name: 'Maria',
  role: Role.USER,
  isActive: true,
};

const ADMIN: AuthenticatedUser = { ...USER, id: 'admin-1', role: Role.ADMIN };

describe('RolesGuard', () => {
  it('libera rotas sem perfis exigidos', () => {
    expect(createGuard(undefined).canActivate(createContext(USER))).toBe(true);
    expect(createGuard([]).canActivate(createContext(USER))).toBe(true);
  });

  it('libera quando o perfil do usuario esta entre os exigidos', () => {
    expect(
      createGuard([Role.ADMIN]).canActivate(createContext(ADMIN)),
    ).toBe(true);
  });

  it('bloqueia quando o perfil nao corresponde', () => {
    expect(() =>
      createGuard([Role.ADMIN]).canActivate(createContext(USER)),
    ).toThrow(ForbiddenException);
  });

  it('exige autenticacao quando nao ha usuario na requisicao', () => {
    expect(() =>
      createGuard([Role.ADMIN]).canActivate(createContext(undefined)),
    ).toThrow(UnauthorizedException);
  });
});
