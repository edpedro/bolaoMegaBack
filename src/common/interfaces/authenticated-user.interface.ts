import { Role } from '@prisma/client';

export interface AuthenticatedUser {
  id: string;
  name: string;
  role: Role;
  isActive: boolean;
}

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}
