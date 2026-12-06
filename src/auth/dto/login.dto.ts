import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: '123.456.789-09' })
  @IsString()
  @MinLength(11)
  @MaxLength(14)
  cpf!: string;
}
