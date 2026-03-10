import 'dotenv/config';
import { loadState, saveState, addLog } from './state.js';
import { loadLedger } from './ledger.js';
import { startServer } from './server.js';
import { runWritingLoop } from './loop.js';

const PORT = parseInt(process.env.PORT ?? '3000', 10);

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('Error: ANTHROPIC_API_KEY is not set. Copy .env.example to .env and add your key.');
    process.exit(1);
  }

  await Promise.all([loadState(), loadLedger()]);
  await startServer(PORT);
  await addLog('info', 'Server started.');

  // Graceful shutdown
  process.on('SIGINT', async () => {
    await addLog('info', 'Shutting down — saving state.');
    await saveState();
    process.exit(0);
  });

  // Run the writing loop in the background — it never throws, errors are logged
  runWritingLoop().catch(async (err) => {
    await addLog('error', `Fatal loop error: ${err}`);
  });
}

main();
