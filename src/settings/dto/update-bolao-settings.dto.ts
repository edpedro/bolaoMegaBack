import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class UpdateBolaoSettingsDto {
  @ApiProperty({
    description: 'Numero do concurso alvo das novas participacoes',
    example: 2951,
    minimum: 1,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  currentContestNumber!: number;
}
