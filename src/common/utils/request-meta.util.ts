import type { Request } from 'express';
import { RequestMeta } from '../interfaces/authenticated-user.interface';

export function requestMeta(request: Request): RequestMeta {
  return {
    ip: request.ip,
    userAgent: request.get('user-agent') ?? undefined,
  };
}
