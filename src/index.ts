import { createServer } from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { openDatabase } from './db/database.js';
import { OpenMeteoClient } from './openMeteo/client.js';

const db = openDatabase(config.dbPath);
const client = new OpenMeteoClient({ timeoutMs: config.upstreamTimeoutMs });
const { yoga } = createApp({ db, client, ttlMs: config.forecastTtlMs, days: config.forecastDays });

const server = createServer(yoga);
server.listen(config.port, () => {
  console.log(`GraphQL ready at http://localhost:${config.port}/graphql (db: ${config.dbPath})`);
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  // Idle keep-alive connections (e.g. an open GraphiQL tab) would otherwise hold close() open.
  server.closeIdleConnections();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
