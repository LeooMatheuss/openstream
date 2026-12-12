import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { AppError } from '../../../platform/http/problem.js';

/** Quem está assistindo: o perfil ativo da sessão e o limite de classificação que ele impõe. */
export interface Viewer {
  userId: string;
  profileId: string;
  isKids: boolean;
  /** Idade mínima máxima permitida (ex.: 12). `null` = sem restrição. */
  maxAge: number | null;
  locale: string;
}

@Injectable()
export class ViewerService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  /** Resolve o perfil ativo da sessão. Sem perfil escolhido, o cliente deve levar à seleção. */
  async resolve(userId: string, sessionId: string): Promise<Viewer> {
    const row = await this.db
      .selectFrom('sessions as s')
      .innerJoin('profiles as p', 'p.id', 's.active_profile_id')
      .innerJoin('users as u', 'u.id', 's.user_id')
      .leftJoin('maturity_ratings as m', 'm.id', 'p.max_maturity_rating_id')
      .select([
        'p.id as profileId',
        'p.is_kids as isKids',
        'p.preferred_locale as profileLocale',
        'u.locale as userLocale',
        'm.min_age as maxAge',
      ])
      .where('s.id', '=', sessionId)
      .where('s.user_id', '=', userId)
      .executeTakeFirst();
    if (!row) {
      throw new AppError(
        HttpStatus.CONFLICT,
        'PROFILE_NOT_SELECTED',
        'Escolha um perfil para continuar.',
      );
    }
    return {
      userId,
      profileId: row.profileId,
      isKids: row.isKids,
      maxAge: row.maxAge,
      locale: row.profileLocale ?? row.userLocale,
    };
  }
}
