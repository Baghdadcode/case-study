import { type Queryable, pool } from '../shared/db/db.js';
import type { AuditEntry } from './audit.model.js';

const INSERT_SQL = `
  INSERT INTO audit_log (user_id, action, entity_type, entity_id)
  VALUES ($1, $2, $3, $4)
`;

// Append-only: there is deliberately no update or delete here. Usually called with a
// transaction's client, so the audit row is committed together with the change it records.
export const auditRepository = {
  async record({ userId, action, entityType, entityId }: AuditEntry, db: Queryable = pool): Promise<void> {
    await db.query(INSERT_SQL, [userId, action, entityType, entityId]);
  },
};
