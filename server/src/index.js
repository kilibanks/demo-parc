import { createApp } from './app.js';
import { config } from './config.js';
import { notifyOverdueTrips } from './jobs.js';

createApp().listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Mzigo API running on http://localhost:${config.port}  (SMS: ${config.sms.provider})`);
});

const checkLate = () => notifyOverdueTrips().catch((e) => console.error('Late-trip check failed:', e.message));
checkLate();
setInterval(checkLate, 60_000);
