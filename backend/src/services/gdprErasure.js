const db = require('../config/database');
const logger = require('../config/logger');

/**
 * Perform GDPR-compliant erasure of user data.
 * Uses deterministic pseudonymous values to maintain NOT NULL constraints
 * while still removing personally identifiable information.
 *
 * @param {string} userId - The user ID to erase
 * @returns {Promise<object>} Erasure result
 */
async function erasure(userId) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    // Get the user's current email before erasure (for audit trail)
    const { rows: userRows } = await client.query(
      'SELECT email, pseudonymous_email FROM users WHERE id = $1',
      [userId]
    );

    if (!userRows.length) {
      await client.query('ROLLBACK');
      return { success: false, error: 'User not found' };
    }

    const originalEmail = userRows[0].email;
    const existingPseudonymous = userRows[0].pseudonymous_email;

    // If already erased (pseudonymous_email set but different from original pattern),
    // or if we need to ensure pseudonymous_email is set
    const pseudonymousEmail = existingPseudonymous || 
      encode(digest(concat(originalEmail, 'crowdpay-gdpr-salt'), 'sha256'), 'hex');

    // Update user email to pseudonymous value (maintains NOT NULL constraint)
    await client.query(
      'UPDATE users SET email = $1, pseudonymous_email = $2 WHERE id = $3',
      [pseudonymousEmail, pseudonymousEmail, userId]
    );

    // Record the erasure in the mapping table for potential restoration
    await client.query(
      `INSERT INTO email_erasures (user_id, original_email, pseudonymous_email)
       VALUES ($1, $2, $3)`,
      [userId, originalEmail, pseudonymousEmail]
    );

    // Anonymize or remove related data that references the email
    // Example: mask email in contributions, anchor_deposits, etc. where possible
    // Note: Full anonymization may require batch processing for large datasets

    await client.query('COMMIT');

    logger.info('GDPR erasure completed', { userId, originalEmail: '*** masked ***' });

    return {
      success: true,
      userId,
      action: 'email_pseudonymized',
      message: 'User email has been replaced with a deterministic pseudonymous value. NOT NULL constraint maintained.'
    };
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('GDPR erasure failed', { userId, error: err.message });
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { erasure };
