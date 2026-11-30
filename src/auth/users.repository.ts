import { pool } from '../shared/db/db.js';

export const usersRepository = {
  async exists(userId: string): Promise<boolean> {
    const result = await pool.query('SELECT 1 FROM users WHERE id = $1', [userId]);
    return (result.rowCount ?? 0) > 0;
  },
};
