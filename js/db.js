import config from '../config.js';
import { cloud } from './db-cloud.js';
import { local } from './db-local.js';
export const db = config.url && config.key ? cloud(config) : local();
