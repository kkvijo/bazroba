import { config } from './config.js';
import { createApp } from './app.js';
import { railStatus } from './payments/rails.js';
import { startSweep } from './payments/service.js';

const app = createApp();
app.listen(config.port, () => {
  const p = railStatus();
  console.log(`[api] http://localhost:${config.port}  payments: ${p.rail} (${p.available ? 'on' : 'OFF'})  admin API: ${config.adminToken ? 'on' : 'off'}`);
  startSweep();
});
