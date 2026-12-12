import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { ProfileService } from '../application/profile.service.js';
import { CurrentAuth, Public, type AuthContext } from './auth.decorators.js';
import {
  CreateProfileDto,
  MaturityRatingDto,
  ProfileDto,
  SelectProfileDto,
  UpdateProfileDto,
} from './dto/profile.dto.js';

@ApiTags('profiles')
@Controller('me/profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  @ApiOperation({ summary: 'Perfis da conta' })
  @ApiOkResponse({ type: [ProfileDto] })
  list(@CurrentAuth() auth: AuthContext): Promise<ProfileDto[]> {
    return this.profiles.list(auth.userId);
  }

  @Post()
  @ApiOperation({ summary: 'Criar perfil' })
  @ApiCreatedResponse({ type: ProfileDto })
  create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateProfileDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ProfileDto> {
    return this.profiles.create(auth.userId, dto, meta);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Atualizar perfil' })
  @ApiOkResponse({ type: ProfileDto })
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProfileDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<ProfileDto> {
    return this.profiles.update(auth.userId, id, dto, meta);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Excluir perfil' })
  @ApiNoContentResponse()
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.profiles.remove(auth.userId, id, meta);
  }

  @Post(':id/select')
  @HttpCode(200)
  @ApiOperation({ summary: 'Selecionar perfil (valida o PIN quando houver)' })
  @ApiOkResponse({ type: ProfileDto })
  select(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SelectProfileDto,
  ): Promise<ProfileDto> {
    return this.profiles.select(auth.userId, auth.sessionId, id, dto.pin);
  }
}

@ApiTags('reference')
@Controller('maturity-ratings')
export class MaturityRatingsController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'Classificações indicativas disponíveis' })
  @ApiOkResponse({ type: [MaturityRatingDto] })
  async list(): Promise<MaturityRatingDto[]> {
    const rows = await this.profiles.maturityRatings();
    return rows.map((r) => ({
      id: r.id,
      system: r.system,
      code: r.code,
      minAge: r.min_age,
      label: r.label,
    }));
  }
}
