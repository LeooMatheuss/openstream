import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';

const PIN = /^[0-9]{4,6}$/;
const LOCALE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
const LANGUAGE = /^[a-z]{2,3}$/;
export const SUBTITLE_MODES = ['off', 'auto', 'always'] as const;

export class PlaybackPreferencesDto {
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    example: 'pt',
    description: 'Áudio preferido (ISO 639-1); null = idioma original do título',
  })
  audioLanguage: string | null;
  @ApiProperty({
    enum: SUBTITLE_MODES,
    description:
      'off: desligada; auto: liga quando o áudio não está no idioma da legenda; always: sempre',
  })
  subtitleMode: (typeof SUBTITLE_MODES)[number];
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Idioma da legenda; null = o idioma do perfil',
  })
  subtitleLanguage: string | null;
  @ApiProperty() autoplayNext: boolean;
}

export class ProfileDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ example: 'avatar-01' }) avatar: string;
  @ApiProperty() isKids: boolean;
  @ApiPropertyOptional({ nullable: true, type: String, example: 'BR-12' })
  maxMaturityRatingId: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) preferredLocale: string | null;
  @ApiProperty({ type: PlaybackPreferencesDto }) playback: PlaybackPreferencesDto;
  @ApiProperty({
    description: 'Consentiu usar a navegação (páginas, trailers, buscas) nas recomendações',
  })
  browseSignals: boolean;
  @ApiProperty() hasPin: boolean;
  @ApiProperty() createdAt: Date;
}

class ProfileFields {
  @ApiPropertyOptional({ pattern: '^avatar-[0-9]{2}$' })
  @IsOptional()
  @Matches(/^avatar-[0-9]{2}$/, { message: 'Avatar inválido.' })
  avatar?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isKids?: boolean;

  @ApiPropertyOptional({ nullable: true, type: String, description: 'null remove o limite.' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  maxMaturityRatingId?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(LOCALE, { message: 'Idioma inválido (use o formato pt-BR).' })
  preferredLocale?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, description: 'null = idioma original' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(LANGUAGE, { message: 'Idioma de áudio inválido (use o formato pt).' })
  audioLanguage?: string | null;

  @ApiPropertyOptional({ enum: SUBTITLE_MODES })
  @IsOptional()
  @IsIn(SUBTITLE_MODES)
  subtitleMode?: (typeof SUBTITLE_MODES)[number];

  @ApiPropertyOptional({ nullable: true, type: String, description: 'null = idioma do perfil' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(LANGUAGE, { message: 'Idioma de legenda inválido (use o formato pt).' })
  subtitleLanguage?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoplayNext?: boolean;

  @ApiPropertyOptional({
    description:
      'Consentimento para usar a navegação nas recomendações (desligado por padrão; não vale para perfil infantil). Desligar apaga os sinais.',
  })
  @IsOptional()
  @IsBoolean()
  browseSignals?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'PIN de 4 a 6 dígitos; null remove o PIN.',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(PIN, { message: 'O PIN deve ter de 4 a 6 dígitos.' })
  pin?: string | null;
}

export class CreateProfileDto extends ProfileFields {
  @ApiProperty({ maxLength: 40 })
  @IsString()
  @Length(1, 40, { message: 'O nome deve ter entre 1 e 40 caracteres.' })
  name: string;
}

export class UpdateProfileDto extends ProfileFields {
  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @Length(1, 40, { message: 'O nome deve ter entre 1 e 40 caracteres.' })
  name?: string;
}

export class SelectProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(PIN, { message: 'O PIN deve ter de 4 a 6 dígitos.' })
  pin?: string;
}

export class MaturityRatingDto {
  @ApiProperty({ example: 'BR-14' }) id: string;
  @ApiProperty({ example: 'BR-CLASSIND' }) system: string;
  @ApiProperty({ example: '14' }) code: string;
  @ApiProperty() minAge: number;
  @ApiProperty() label: string;
}
