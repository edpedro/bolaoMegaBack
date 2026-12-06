import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export class MegaSenaSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MegaSenaSourceError';
  }
}

export interface FetchedSource {
  content: string;
  filename: string;
}

const DEFAULT_HOSTS = [
  'servicebus2.caixa.gov.br',
  'loteriascaixa-api.herokuapp.com',
];

@Injectable()
export class MegaSenaFetcher {
  constructor(private readonly config: ConfigService) {}

  get allowedHosts(): string[] {
    const raw = this.config.get<string>('MEGA_SENA_IMPORT_HOSTS', '');
    const parsed = raw
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter((host) => host.length > 0);

    return parsed.length > 0 ? parsed : DEFAULT_HOSTS;
  }

  get timeoutMs(): number {
    const parsed = Number(
      this.config.get<string>('MEGA_SENA_IMPORT_TIMEOUT_MS', '10000'),
    );
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 10000;
  }

  async fetch(sourceUrl: string): Promise<FetchedSource> {
    let url: URL;
    try {
      url = new URL(sourceUrl);
    } catch {
      throw new MegaSenaSourceError('URL de origem invalida');
    }

    if (url.protocol !== 'https:') {
      throw new MegaSenaSourceError('A origem deve usar HTTPS');
    }

    if (!this.allowedHosts.includes(url.hostname.toLowerCase())) {
      throw new MegaSenaSourceError(
        `Host nao permitido. Hosts aceitos: ${this.allowedHosts.join(', ')}`,
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          accept: 'application/json, text/csv;q=0.9, */*;q=0.8',
        },
      });

      if (!response.ok) {
        throw new MegaSenaSourceError(
          `A origem respondeu com status ${response.status}`,
        );
      }

      const content = await response.text();
      if (content.trim().length === 0) {
        throw new MegaSenaSourceError('A origem retornou conteudo vazio');
      }

      return {
        content,
        filename: url.pathname.split('/').pop() || 'mega-sena',
      };
    } catch (error) {
      if (error instanceof MegaSenaSourceError) {
        throw error;
      }

      throw new MegaSenaSourceError(
        `Falha ao acessar a origem: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
