import fs from 'node:fs';
import { config } from '../config.js';

for (const f of [config.dbFile, `${config.dbFile}-wal`, `${config.dbFile}-shm`]) {
  if (fs.existsSync(f)) fs.rmSync(f);
}
console.log('Deleted database. Run "npm run db:migrate && npm run db:seed" to rebuild it.');
