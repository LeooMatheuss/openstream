import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { AuditService } from '../../audit/audit.service.js';
import { addDays } from '../domain/license-rules.js';
import { LicenseCheck } from './license-check.service.js';

/** Documentos de licença ficam 5 anos depois que a licença deixa de valer (política de retenção). */
export const DOCUMENT_RETENTION_YEARS = 5;

/**
 * Expurgo dos documentos comprobatórios de licenças encerradas (revogadas, recusadas ou vencidas há
 * mais de 5 anos). A licença continua registrada, com a data do expurgo; o arquivo e a linha do
 * documento saem. Roda na manutenção do worker.
 */
@Injectable()
export class LicenseRetention {
  private readonly logger = new Logger(LicenseRetention.name);

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly storage: ObjectStorage,
    private readonly check: LicenseCheck,
    private readonly audit: AuditService,
  ) {}

  async purgeDocuments(now = new Date()): Promise<number> {
    const cutoffDay = addDays(this.check.today(now), -365 * DOCUMENT_RETENTION_YEARS);
    const cutoff = sql<Date>`${now}::timestamptz - make_interval(years => ${DOCUMENT_RETENTION_YEARS})`;
    const licenses = await this.db
      .selectFrom('licenses')
      .select('id')
      .where('documents_purged_at', 'is', null)
      .where(({ or, and, eb }) =>
        or([
          and([eb('status', '=', 'revoked'), eb('revoked_at', '<', cutoff)]),
          and([eb('status', '=', 'rejected'), eb('reviewed_at', '<', cutoff)]),
          and([eb('valid_until', 'is not', null), eb('valid_until', '<', cutoffDay)]),
        ]),
      )
      .limit(200)
      .execute();
    for (const { id } of licenses) {
      await this.storage.deletePrefix(`licenses/${id}/`);
      await this.db.transaction().execute(async (trx) => {
        const removed = await trx
          .deleteFrom('license_documents')
          .where('license_id', '=', id)
          .executeTakeFirst();
        await trx
          .updateTable('licenses')
          .set({ documents_purged_at: now })
          .where('id', '=', id)
          .execute();
        await this.audit.record(
          {
            actorUserId: null,
            action: 'license.documents_purged',
            entityType: 'license',
            entityId: id,
            metadata: { documents: Number(removed.numDeletedRows) },
          },
          trx,
        );
      });
    }
    if (licenses.length) this.logger.log(`Documentos expurgados de ${licenses.length} licença(s).`);
    return licenses.length;
  }
}
