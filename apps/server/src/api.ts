import { createApp } from "./app.js";
import { realClock } from "./clock.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
const port = Number(new URL(config.API_URL).port) || 3000;

const server = createApp({ db, config, clock: realClock }).listen(port, () => {
  console.log(`API listening on port ${port}`);
});

// Graceful stop (docker stop sends SIGTERM): finish open requests, then close the DB pool.
function shutDown(): void {
  server.close(() => {
    void db.end().then(() => process.exit(0));
  });
  // Safety net: keep-alive connections can hold close() open.
  setTimeout(() => process.exit(0), 10_000).unref();
}
process.on("SIGTERM", shutDown);
process.on("SIGINT", shutDown);
