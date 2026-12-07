import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdatePixSettingsDto {
  @ApiProperty({
    example: '+5581999999999',
    description:
      'Numero de celular com DDD. Parenteses, espacos e tracos sao removidos automaticamente.',
    maxLength: 200,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  pixKey!: string;

  @ApiProperty({ example: 'Joao Souza', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  receiverName!: string;

  @ApiProperty({ example: 'SAO PAULO', maxLength: 60 })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  receiverCity!: string;

  @ApiPropertyOptional({
    description:
      'Imagem do QR Code em data URI. Se omitida, o backend gera a partir do codigo copia e cola.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2_000_000)
  qrCodeImage?: string;

  @ApiProperty({
    description: 'Codigo PIX copia e cola',
    maxLength: 2000,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  pixCopyPaste!: string;

  @ApiProperty({ example: 1200, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amountCents!: number;
}
