import { migrate } from './client.js';
import { config } from '../config.js';

migrate();
console.log(`Database ready at ${config.dbFile}`);
