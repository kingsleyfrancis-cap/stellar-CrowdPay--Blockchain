const db = require('../config/database');
const logger = require('../config/logger');

async function createNotification(userId, { type, title, body, link, idempotency_key }) {
  try {
    // If an idempotency key is provided, check for existing notification first
    if (idempotency_key) {
      const { rows: existing } = await db.query(
        `SELECT id FROM notifications WHERE user_id = $1 AND type = $2 AND idempotency_key = $3`,
        [userId, type, idempotency_key]
      );
      if (existing.length) {
        // Return existing notification; do not insert duplicate
        return existing[0].id;
      }
    }

    const query = idempotency_key
      ? `INSERT INTO notifications (user_id, type, title, body, link, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6)`
      : `INSERT INTO notifications (user_id, type, title, body, link)
         VALUES ($1, $2, $3, $4, $5)`;

    const params = idempotency_key
      ? [userId, type, title, body || null, link || null, idempotency_key]
      : [userId, type, title, body || null, link || null];

    await db.query(query, params);
  } catch (err) {
    logger.error('Failed to create notification', { user_id: userId, type, error: err.message });
  }
}

module.exports = { createNotification };
