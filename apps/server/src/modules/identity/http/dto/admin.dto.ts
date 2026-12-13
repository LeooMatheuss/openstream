import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SessionDto } from './me.dto.js';

export const USER_STATUSES = ['active', 'blocked', 'deleted'] as const;

export class UserListQueryDto {
  @ApiPropertyOptional({ description: 'Busca por e-mail ou nome.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: USER_STATUSES })
  @IsOptional()
  @IsIn(USER_STATUSES)
  status?: (typeof USER_STATUSES)[number];

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page: number = 1;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 25;
}

export class AdminUserSummaryDto {
  @ApiProperty() id: string;
  @ApiProperty() email: string;
  @ApiProperty() displayName: string;
  @ApiProperty({ enum: USER_STATUSES }) status: string;
  @ApiProperty() emailVerified: boolean;
  @ApiPropertyOptional({ nullable: true, type: Date }) lastLoginAt: Date | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ type: [String] }) roles: string[];
}

export class AdminUserPageDto {
  @ApiProperty({ type: [AdminUserSummaryDto] }) items: AdminUserSummaryDto[];
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
  @ApiProperty() total: number;
}

export class AdminProfileSummaryDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty() isKids: boolean;
  @ApiProperty() createdAt: Date;
}

export class AdminUserDetailDto extends AdminUserSummaryDto {
  @ApiProperty() locale: string;
  @ApiPropertyOptional({ nullable: true, type: String }) blockedReason: string | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) passwordChangedAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) deletedAt: Date | null;
  @ApiProperty({ type: [String] }) permissions: string[];
  @ApiProperty({ type: [SessionDto] }) sessions: SessionDto[];
  @ApiProperty({ type: [AdminProfileSummaryDto] }) profiles: AdminProfileSummaryDto[];
}

export class BlockUserDto {
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @Length(3, 500, { message: 'Informe o motivo (3 a 500 caracteres).' })
  reason: string;
}

export class SetRolesDto {
  @ApiProperty({ type: [String], example: ['viewer', 'support'] })
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  roles: string[];
}

export class PermissionDto {
  @ApiProperty() key: string;
  @ApiProperty() description: string;
}

export class RoleDto {
  @ApiProperty() key: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true, type: String }) description: string | null;
  @ApiProperty() isSystem: boolean;
  @ApiProperty({ type: [String] }) permissions: string[];
}
