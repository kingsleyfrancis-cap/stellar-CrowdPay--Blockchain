ALTER TABLE notifications ADD COLUMN idempotency_key TEXT;
CREATE INDEX ON notifications (idempotency_key) WHERE idempotency_key IS NOT NULL;
