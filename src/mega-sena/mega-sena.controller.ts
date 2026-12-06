import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '../common/pagination';
import { ListContestResultsQueryDto } from './dto/list-contest-results-query.dto';
import { ListContestsQueryDto } from './dto/list-contests-query.dto';
import { MegaSenaContestsService } from './mega-sena-contests.service';
import { MegaSenaResultsService } from './mega-sena-results.service';
import {
  ContestResultsView,
  ContestView,
} from './mega-sena.types';

@ApiTags('mega-sena')
@ApiBearerAuth()
@Controller('mega-sena/contests')
export class MegaSenaController {
  constructor(
    private readonly contests: MegaSenaContestsService,
    private readonly results: MegaSenaResultsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lista os concursos cadastrados' })
  list(
    @Query() query: ListContestsQueryDto,
  ): Promise<PaginatedResult<ContestView>> {
    return this.contests.list(query);
  }

  @Get('latest')
  @ApiOperation({ summary: 'Retorna o concurso mais recente' })
  latest(): Promise<ContestView> {
    return this.contests.latest();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalha um concurso' })
  detail(@Param('id') id: string): Promise<ContestView> {
    return this.contests.findOne(id);
  }

  @Get(':id/results')
  @ApiOperation({
    summary: 'Lista os jogos conferidos no concurso com resumo de acertos',
  })
  listResults(
    @Param('id') id: string,
    @Query() query: ListContestResultsQueryDto,
  ): Promise<ContestResultsView> {
    return this.results.listResults(id, query);
  }
}
