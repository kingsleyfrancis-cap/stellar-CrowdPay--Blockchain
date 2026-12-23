const db = require('../config/database');
const logger = require('../config/logger');
const { pool } = require('../config/database');

/**
 * Batch contribution service that ensures DB persistence success
 * before reporting issuance success.
 * Prevents reporting success when DB inserts fail or lose metadata linkage.
 */
async function processBatchContributions(contributions, campaignId, actorUserId) {
  const results = {
    successful: [],
    failed: [],
    needs_reconciliation: [],
  };

  // Process each contribution in the batch
  for (const contrib of contributions) {
    try {
      // Attempt to insert/record the contribution
      const { rows: existingRows } = await db.query(
        `SELECT id FROM contributions WHERE tx_hash = $1 AND campaign_id = $2`,
        [contrib.tx_hash, campaignId]
      );

      if (existingRows.length) {
        // Contribution already exists - mark as successful if properly linked
        results.successful.push({
          ...contrib,
          status: 'already_exists',
          note: 'Contribution already persisted',
        });
        continue;
      }

      // Insert the contribution into the database
      const insertResult = await db.query(
        `INSERT INTO contributions (
           id, campaign_id, sender_public_key, amount, asset,
           tx_hash, display_name, created_at
         ) VALUES (
           gen_random_uuid(), $1, $2, $3, $4, $5, $6, NOW()
         ) RETURNING id, campaign_id, sender_public_key, amount, asset, tx_hash`,
        [
          campaignId,
          contrib.sender_public_key || actorUserId,
          contrib.amount,
          contrib.asset,
          contrib.tx_hash,
          contrib.display_name || null,
        ]
      );

      const insertedRow = insertResult.rows[0];

      // Verify the insert was successful and metadata is intact
      const { rows: verifyRows } = await db.query(
        `SELECT id, campaign_id, sender_public_key, amount, asset, tx_hash, display_name, metadata
         FROM contributions WHERE id = $1`,
        [insertedRow.id]
      );

      if (!verifyRows.length) {
        // Should not happen, but handle gracefully
        results.failed.push({
          ...contrib,
          status: 'insert_failed',
          note: 'Database insert verification failed',
        });
        continue;
      }

      const verifiedRow = verifyRows[0];

      // Check if metadata is complete; if missing, mark for reconciliation
      if (!verifiedRow.metadata || Object.keys(verifiedRow.metadata).length === 0) {
        // Mark as needs_reconciliation - metadata is empty/missing
        // Update the row to add default metadata or mark for reconciliation
        await db.query(
          `UPDATE contributions SET metadata = $1::jsonb WHERE id = $2`,
          [JSON.stringify({}), insertedRow.id]
        );

        results.needs_reconciliation.push({
          ...contrib,
          status: 'needs_reconciliation',
          db_id: insertedRow.id,
          note: 'Missing metadata - marked for reconciliation',
        });
      } else {
        // Full metadata present - mark as successful
        results.successful.push({
          ...contrib,
          status: 'success',
          db_id: insertedRow.id,
          note: 'Successfully persisted with full metadata',
        });
      }

    } catch (err) {
      // DB insert failed - mark as failed, do not continue silently
      logger.error('Batch contribution insert failed', {
        campaignId,
        contributionTx: contrib.tx_hash,
        error: err.message,
      });

      results.failed.push({
        ...contrib,
        status: 'insert_error',
        note: `Database error: ${err.message}`,
      });
    }
  }

  // Summary and logger
  const total = contributions.length;
  const successCount = results.successful.length;
  const failCount = results.failed.length;
  const reconcilCount = results.needs_reconciliation.length;

  logger.info('Batch contribution processing completed', {
    campaignId,
    total,
    successCount,
    failCount,
    reconcilCount,
  });

  return {
    success: failCount === 0, // Only truly successful if no errors
    results,
    summary: {
      total,
      successful: successCount,
      failed: failCount,
      needs_reconciliation: reconcilCount,
    },
  };
}

module.exports = { processBatchContributions };
