import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { requestMeta } from '../common/utils/request-meta.util';
import { ImportMegaSenaUrlDto } from './dto/import-mega-sena-url.dto';
import {
  MegaSenaImportService,
  MegaSenaImportSummary,
} from './mega-sena-import.service';

@ApiTags('admin/mega-sena')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/mega-sena')
export class AdminMegaSenaController {
  constructor(private readonly importService: MegaSenaImportService) {}

  @Post('import')
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({
    summary:
      'Importa concursos da Mega-Sena via upload (JSON/CSV) ou URL HTTPS permitida (somente ADMIN)',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        sourceUrl: {
          type: 'string',
          description: 'URL HTTPS alternativa ao upload',
        },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file'))
  import(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() request: Request,
    @UploadedFile() file?: Express.Multer.File,
    @Body() body?: ImportMegaSenaUrlDto,
  ): Promise<MegaSenaImportSummary> {
    if (file) {
      return this.importService.importFromFile(
        file,
        actor,
        requestMeta(request),
      );
    }

    if (body?.sourceUrl) {
      return this.importService.importFromUrl(
        body.sourceUrl,
        actor,
        requestMeta(request),
      );
    }

    throw new BadRequestException({
      code: 'MEGA_SENA_IMPORT_SOURCE_REQUIRED',
      message: 'Envie um arquivo no campo file ou informe sourceUrl',
    });
  }
}
