import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUrl } from 'class-validator';

export class ImportMegaSenaUrlDto {
  @ApiPropertyOptional({
    description:
      'URL HTTPS de um arquivo JSON/CSV em host permitido (MEGA_SENA_IMPORT_HOSTS)',
    example:
      'https://loteriascaixa-api.herokuapp.com/api/megasena/2950',
  })
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  sourceUrl?: string;
}
