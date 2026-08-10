import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import type { AppContext } from './context.js';
import { openDatabase } from './db/connection.js';
import { migrate } from './db/migrate.js';
import { repairPhantomSnapshots, repairPreHistoryZeroSnapshots } from './db/repair.js';
import { seed } from './db/seed.js';
import { startScheduler } from './jobs/scheduler.js';
import { createLogger } from './lib/logger.js';
import { checkBackupDir } from './modules/backup/service.js';
import { RealPriceProvider, SimulatedPriceProvider } from './modules/market/provider.js';
import { hydrateDiscoveredInstruments } from './modules/market/service.js';

const config = loadConfig();
const log = createLogger(config);
const db = openDatabase(config.dbPath);
const applied = migrate(db);
if (applied.length > 0) log.info({ migrations: applied }, 'applied database migrations');
repairPhantomSnapshots(db, () => new Date());
repairPreHistoryZeroSnapshots(db);
if (config.seedOnStart) {
  seed(db);
  log.info('demo account seeded (SEED_ON_START=1)');
}

const ctx: AppContext = {
  db,
  config,
  now: () => new Date(),
  prices: config.priceProvider === 'real' ? new RealPriceProvider({ logger: log }) : new SimulatedPriceProvider(),
  log,
};
log.info({ priceProvider: config.priceProvider }, 'price provider selected');
hydrateDiscoveredInstruments(ctx); // restore ISIN-resolved funds discovered before a restart

// Surface a misconfigured/unwritable backup directory loudly at startup rather
// than letting every backup fail silently in the background (see BACKUP.md).
checkBackupDir(ctx);

const app = buildApp(ctx);
const { stop: stopScheduler } = startScheduler(ctx);

const server = app.listen(config.port, () => {
  log.info({ port: config.port, env: config.env }, `Concise API listening on http://localhost:${config.port}`);
});

function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  stopScheduler();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
