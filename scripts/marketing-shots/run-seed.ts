import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seedMarketingData } from './seed';

// Seeds the demo workspaces (local Supabase only) and writes their ids to .out/ids.json for the capture spec.
const ids = await seedMarketingData();
mkdirSync(join(import.meta.dirname, '.out'), { recursive: true });
writeFileSync(join(import.meta.dirname, '.out', 'ids.json'), JSON.stringify(ids, null, 2));
console.log('seeded', ids);
