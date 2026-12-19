import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { KYSELY, type Db, type DbExecutor } from '../database/database.js';
import { Errors } from '../http/problem.js';
import { recommendationWeightsSchema } from '../../modules/experience/domain/recommendation-weights.js';

/** Configurações conhecidas e seus formatos. Chaves desconhecidas são rejeitadas. */
export const SETTINGS = {
  'auth.registration_enabled': z.boolean(),
  'auth.max_sessions_per_user': z.number().int().min(1).max(100),
  'profiles.max_per_account': z.number().int().min(1).max(10),
  'licenses.require_second_reviewer': z.boolean(),
  'playback.max_concurrent_streams': z.number().int().min(1).max(20),
  'recommendations.weights': recommendationWeightsSchema,
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]>;

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTINGS, key);
}

@Injectable()
export class SettingsService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  async get<K extends SettingKey>(key: K, db: DbExecutor = this.db): Promise<SettingValue<K>> {
    const row = await db
      .selectFrom('system_settings')
      .select('value')
      .where('key', '=', key)
      .executeTakeFirst();
    if (!row) throw new Error(`Configuração ausente: ${key}`);
    return SETTINGS[key].parse(row.value) as SettingValue<K>;
  }

  async list() {
    return this.db
      .selectFrom('system_settings')
      .select(['key', 'value', 'description', 'updated_at', 'updated_by'])
      .orderBy('key')
      .execute();
  }

  async set(key: string, value: unknown, actorUserId: string, db: DbExecutor = this.db) {
    if (!isSettingKey(key)) throw Errors.notFound('Configuração desconhecida.');
    const parsed = SETTINGS[key].safeParse(value);
    if (!parsed.success) {
      throw Errors.badRequest('INVALID_SETTING_VALUE', 'Valor inválido para esta configuração.');
    }
    return db
      .updateTable('system_settings')
      .set({ value: JSON.stringify(parsed.data), updated_by: actorUserId, updated_at: new Date() })
      .where('key', '=', key)
      .returning(['key', 'value', 'description', 'updated_at', 'updated_by'])
      .executeTakeFirstOrThrow();
  }
}
