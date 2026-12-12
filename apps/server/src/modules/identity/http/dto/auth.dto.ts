import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';
import { PASSWORD_MAX_LENGTH } from '../../domain/password-policy.js';
import { MeDto } from './me.dto.js';

export const DEVICE_PLATFORMS = [
  'web',
  'android',
  'android_tv',
  'ios',
  'desktop',
  'smart_tv',
  'other',
] as const;

export class RegisterDto {
  @ApiProperty({ example: 'maria@exemplo.org' })
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(254)
  email: string;

  @ApiProperty({ minLength: 10, maxLength: PASSWORD_MAX_LENGTH })
  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;

  @ApiProperty({ example: 'Maria', maxLength: 80 })
  @IsString()
  @Length(1, 80, { message: 'O nome deve ter entre 1 e 80 caracteres.' })
  displayName: string;
}

export class EmailDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(254)
  email: string;
}

export class TokenDto {
  @ApiProperty()
  @IsString()
  @Length(20, 200)
  token: string;
}

export class ResetPasswordDto extends TokenDto {
  @ApiProperty({ minLength: 10, maxLength: PASSWORD_MAX_LENGTH })
  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}

export class LoginDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(254)
  email: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Informe a senha.' })
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;

  @ApiPropertyOptional({ description: 'Dispositivo já registrado (reaproveitado no novo login).' })
  @IsOptional()
  @IsUUID()
  deviceId?: string;

  @ApiPropertyOptional({ example: 'TV da sala' })
  @IsOptional()
  @IsString()
  @Length(1, 80)
  deviceName?: string;

  @ApiPropertyOptional({ enum: DEVICE_PLATFORMS })
  @IsOptional()
  @IsIn(DEVICE_PLATFORMS)
  platform?: (typeof DEVICE_PLATFORMS)[number];

  @ApiPropertyOptional({
    enum: ['cookie', 'body'],
    default: 'cookie',
    description:
      'cookie: tokens em cookies httpOnly (navegadores). body: tokens na resposta (apps nativos).',
  })
  @IsOptional()
  @IsIn(['cookie', 'body'])
  delivery?: 'cookie' | 'body';
}

export class RefreshDto {
  @ApiPropertyOptional({ description: 'Obrigatório para apps nativos; navegadores usam o cookie.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  refreshToken?: string;
}

export class AuthSessionDto {
  @ApiProperty({ type: MeDto }) user: MeDto;
  @ApiProperty() sessionId: string;
  @ApiProperty() deviceId: string;
  @ApiProperty({ description: 'Segundos até o token de acesso expirar.' })
  accessTokenExpiresIn: number;
  @ApiPropertyOptional({ description: 'Presente apenas com delivery=body.' })
  accessToken?: string;
  @ApiPropertyOptional({ description: 'Presente apenas com delivery=body.' })
  refreshToken?: string;
}

export class AcceptedDto {
  @ApiProperty() message: string;
}
