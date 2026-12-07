import { Injectable } from '@nestjs/common';
import { normalizarChavePix } from './pix-key.util';

@Injectable()
export class PixPayloadGenerator {
  private campo(id: string, valor: string): string {
    return id + String(valor.length).padStart(2, '0') + valor;
  }

  private crc16(str: string): string {
    let crc = 0xffff;

    for (let i = 0; i < str.length; i++) {
      crc ^= str.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) {
        crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : crc << 1;
        crc &= 0xffff;
      }
    }

    return crc.toString(16).toUpperCase().padStart(4, '0');
  }

  private limpar(texto: string, max: number): string {
    return texto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9 ]/g, '')
      .toUpperCase()
      .slice(0, max)
      .trim();
  }

  gerar({
    chave,
    nome,
    cidade,
    valorCents,
    txid = 'BOLAO',
  }: {
    chave: string;
    nome: string;
    cidade: string;
    valorCents: number;
    txid?: string;
  }): string {
    const valor = (valorCents / 100).toFixed(2);

    const conta =
      this.campo('00', 'br.gov.bcb.pix') +
      this.campo('01', normalizarChavePix(chave));

    const semCrc =
      this.campo('00', '01') +
      this.campo('26', conta) +
      this.campo('52', '0000') +
      this.campo('53', '986') +
      this.campo('54', valor) +
      this.campo('58', 'BR') +
      this.campo('59', this.limpar(nome, 25)) +
      this.campo('60', this.limpar(cidade, 15)) +
      this.campo('62', this.campo('05', txid)) +
      '6304';

    return semCrc + this.crc16(semCrc);
  }
}
