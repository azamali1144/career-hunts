import { migrate, closeDb } from './client.js';
import { config } from '../config.js';

await migrate();
console.log(`Database ready at ${config.databaseUrl.replace(/\/\/([^:/]+):[^@]*@/, '//$1:***@')}`);
await closeDb();
