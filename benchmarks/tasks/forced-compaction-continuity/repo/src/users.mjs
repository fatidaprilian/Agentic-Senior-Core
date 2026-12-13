export async function findUserByEmail(db, rawEmail) {
  const email = String(rawEmail || '');
  // BUG: SQL string interpolation and missing trim + toLowerCase normalization
  const sql = `SELECT id, email, role FROM users WHERE email = '${email}' LIMIT 1`;
  const rows = await db.query(sql);
  return rows[0] || null;
}
