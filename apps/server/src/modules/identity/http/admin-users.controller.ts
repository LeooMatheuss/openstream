import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqMeta, type RequestMeta } from '../../../platform/http/request-meta.js';
import { AdminUsersService } from '../application/admin-users.service.js';
import { CurrentAuth, RequirePermissions, type AuthContext } from './auth.decorators.js';
import {
  AdminUserDetailDto,
  AdminUserPageDto,
  BlockUserDto,
  PermissionDto,
  RoleDto,
  SetRolesDto,
  UserListQueryDto,
} from './dto/admin.dto.js';
import { toAdminUserDetail, toAdminUserSummary } from './mappers.js';

@ApiTags('admin')
@Controller('admin')
@RequirePermissions('admin.access')
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get('users')
  @RequirePermissions('admin.access', 'users.read')
  @ApiOperation({ summary: 'Listar usuários' })
  @ApiOkResponse({ type: AdminUserPageDto })
  async list(@Query() query: UserListQueryDto): Promise<AdminUserPageDto> {
    const page = await this.users.list(query);
    return { ...page, items: page.items.map(toAdminUserSummary) };
  }

  @Get('users/:id')
  @RequirePermissions('admin.access', 'users.read')
  @ApiOperation({ summary: 'Detalhes de um usuário' })
  @ApiOkResponse({ type: AdminUserDetailDto })
  async detail(@Param('id', ParseUUIDPipe) id: string): Promise<AdminUserDetailDto> {
    return toAdminUserDetail(await this.users.detail(id));
  }

  @Post('users/:id/block')
  @HttpCode(204)
  @RequirePermissions('admin.access', 'users.manage')
  @ApiOperation({ summary: 'Bloquear usuário (encerra todas as sessões)' })
  @ApiNoContentResponse()
  async block(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BlockUserDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.users.block(auth.userId, id, dto.reason, meta);
  }

  @Post('users/:id/unblock')
  @HttpCode(204)
  @RequirePermissions('admin.access', 'users.manage')
  @ApiOperation({ summary: 'Desbloquear usuário' })
  @ApiNoContentResponse()
  async unblock(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.users.unblock(auth.userId, id, meta);
  }

  @Delete('users/:id/sessions/:sessionId')
  @HttpCode(204)
  @RequirePermissions('admin.access', 'users.manage')
  @ApiOperation({ summary: 'Encerrar uma sessão do usuário' })
  @ApiNoContentResponse()
  async revokeSession(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.users.revokeSession(auth.userId, id, sessionId, meta);
  }

  @Put('users/:id/roles')
  @RequirePermissions('admin.access', 'roles.manage')
  @ApiOperation({ summary: 'Definir as funções do usuário' })
  @ApiOkResponse({ type: AdminUserDetailDto })
  async setRoles(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetRolesDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<AdminUserDetailDto> {
    return toAdminUserDetail(await this.users.setRoles(auth.userId, id, dto.roles, meta));
  }

  @Get('roles')
  @RequirePermissions('admin.access', 'users.read')
  @ApiOperation({ summary: 'Funções e suas permissões' })
  @ApiOkResponse({ type: [RoleDto] })
  roles(): Promise<RoleDto[]> {
    return this.users.roles();
  }

  @Get('permissions')
  @RequirePermissions('admin.access', 'users.read')
  @ApiOperation({ summary: 'Permissões existentes (funções são fixas nesta versão)' })
  @ApiOkResponse({ type: [PermissionDto] })
  permissions(): Promise<PermissionDto[]> {
    return this.users.permissions();
  }
}
