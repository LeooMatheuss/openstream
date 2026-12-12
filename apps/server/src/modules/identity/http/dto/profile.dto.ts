import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Length, Matches, ValidateIf } from 'class-validator';

const PIN = /^[0-9]{4,6}$/;
const LOCALE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

export class ProfileDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ example: 'avatar-01' }) avatar: string;
  @ApiProperty() isKids: boolean;
  @ApiPropertyOptional({ nullable: true, type: String, example: 'BR-12' })
  maxMaturityRatingId: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) preferredLocale: string | null;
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
