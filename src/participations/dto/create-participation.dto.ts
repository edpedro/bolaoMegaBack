import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Max,
  Min,
} from 'class-validator';

export class CreateParticipationDto {
  @ApiProperty({
    type: [Number],
    example: [5, 10, 23, 33, 42, 53],
    description: 'Exatamente 6 numeros distintos entre 1 e 60',
  })
  @IsArray()
  @ArrayMinSize(6)
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(60, { each: true })
  numbers!: number[];
}
