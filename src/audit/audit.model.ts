export type AuditAction = 'CARD_ACTIVATED';
export type AuditEntityType = 'card';

// One row in the append-only audit_log: who did what to which entity.
export interface AuditEntry {
  userId: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
}
