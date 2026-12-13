import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type { License } from '../../../platform/database/schema.js';
import { isPlayable, todayIn } from '../domain/license-rules.js';

/**
 * Responde "existe licença que autoriza reproduzir este título agora?". Usado pela reprodução
 * (antes de criar a sessão e a cada batimento) e pelo catálogo (para exibir o botão Assistir).
 */
@Injectable()
export class LicenseCheck {
  readonly region: string;
  private readonly timeZone: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.region = config.CATALOG_REGION;
    this.timeZone = config.APP_TIME_ZONE;
  }

  today(now = new Date()): string {
    return todayIn(this.timeZone, now);
  }

  /** A licença válida agora que termina por último (ou `null`). */
  async playableLicense(titleId: string, db: DbExecutor = this.db): Promise<License | null> {
    const map = await this.playableLicenses([titleId], db);
    return map.get(titleId) ?? null;
  }

  async playableLicenses(
    titleIds: string[],
    db: DbExecutor = this.db,
  ): Promise<Map<string, License>> {
    return this.playable('title_id', titleIds, db);
  }

  /** O mesmo para canais ao vivo: licença válida agora, por canal. */
  async playableChannelLicenses(
    channelIds: string[],
    db: DbExecutor = this.db,
  ): Promise<Map<string, License>> {
    return this.playable('channel_id', channelIds, db);
  }

  private async playable(
    column: 'title_id' | 'channel_id',
    ids: string[],
    db: DbExecutor,
  ): Promise<Map<string, License>> {
    const result = new Map<string, License>();
    if (!ids.length) return result;
    const today = this.today();
    const rows = await db
      .selectFrom('licenses')
      .selectAll()
      .where(column, 'in', ids)
      .where('status', '=', 'approved')
      .execute();
    for (const row of rows) {
      const terms = {
        status: row.status,
        allowsStreaming: row.allows_streaming,
        validFrom: row.valid_from,
        validUntil: row.valid_until,
        territories: row.territories,
      };
      if (!isPlayable(terms, today, this.region)) continue;
      const key = row[column]!;
      const current = result.get(key);
      const ends = (l: License) => l.valid_until ?? '9999-12-31';
      if (!current || ends(row) > ends(current)) result.set(key, row);
    }
    return result;
  }

  /** A licença específica ainda autoriza? (Checagem a cada batimento da reprodução.) */
  async stillPlayable(licenseId: string, db: DbExecutor = this.db): Promise<boolean> {
    const row = await db
      .selectFrom('licenses')
      .selectAll()
      .where('id', '=', licenseId)
      .executeTakeFirst();
    if (!row) return false;
    return isPlayable(
      {
        status: row.status,
        allowsStreaming: row.allows_streaming,
        validFrom: row.valid_from,
        validUntil: row.valid_until,
        territories: row.territories,
      },
      this.today(),
      this.region,
    );
  }
}
