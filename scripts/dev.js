import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import concurrently from 'concurrently';

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
// Only read here, not exported. The server loads the file itself, so edits apply when it restarts.
const mongoUri = process.env.MONGODB_URI || parseEnv(readFileSync(path('server/.env'), 'utf8')).MONGODB_URI;

async function startDatabase() {
  // Newer MongoDB builds do not start on every Windows PC. Version 7.0 is the safer choice there.
  if (process.platform === 'win32') process.env.MONGOMS_VERSION ??= '7.0.28';
  console.log('Starting local MongoDB. The first run downloads it, which can take a few minutes.');
  const { MongoMemoryReplSet } = await import('mongodb-memory-server-core');
  const dbPath = path('.data/mongodb');
  mkdirSync(dbPath, { recursive: true });
  try {
    const started = await MongoMemoryReplSet.create({
      replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' },
      instanceOpts: [{ port: 27018, dbPath, storageEngine: 'wiredTiger' }],
    });
    console.log('MongoDB is running. Its data is in .data/mongodb');
    return started;
  } catch (error) {
    console.error(`\nThe local MongoDB did not start: ${error.message}\n`);
    if (process.platform === 'win32') {
      console.error('Install the latest Microsoft Visual C++ Redistributable (x64), restart the PC and try again:');
      console.error('  winget install --id Microsoft.VCRedist.2015+.x64 -e\n');
    }
    console.error('You can also use a free MongoDB Atlas database: put its connection string in server/.env as MONGODB_URI.');
    process.exit(1);
  }
}

const database = mongoUri ? null : await startDatabase();

const { result } = concurrently(
  [
    { name: 'api', command: 'npm run dev -w server', prefixColor: 'yellow' },
    { name: 'web', command: 'npm run dev -w web', prefixColor: 'cyan' },
  ],
  { cwd: path('.'), killOthersOn: ['failure', 'success'] },
);
await result.catch(() => {});
await database?.stop({ doCleanup: false });
process.exit(0);
