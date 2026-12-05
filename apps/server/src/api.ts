import { createApp } from "./app.js";
import { realClock } from "./clock.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
const port = Number(new URL(config.API_URL).port) || 3000;

createApp({ db, config, clock: realClock }).listen(port, () => {
  console.log(`API listening on port ${port}`);
});
