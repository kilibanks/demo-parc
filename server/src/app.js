import express from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authRoutes } from './routes/auth.js';
import { customerRoutes } from './routes/customer.js';
import { messageRoutes } from './routes/messages.js';
import { transporterRoutes } from './routes/transporter.js';
import { publicRoutes } from './routes/public.js';
import { adminRoutes } from './routes/admin.js';

export function createApp() {
  const app = express();
  // Set TRUST_PROXY=1 when hosted behind one reverse proxy, so rate limits see the real visitor.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        // Off so the app also works over plain http on a local network during testing.
        upgradeInsecureRequests: null,
      },
    },
  }));
  app.use(express.json({ limit: '20kb' }));
  app.use((req, _res, next) => {
    req.body ??= {};
    next();
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/my', customerRoutes);
  app.use('/api/parcels', messageRoutes);
  app.use('/api/transport', transporterRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // After `npm run build`, this server also serves the web pages.
  const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: dist }));
  }

  app.use((error, _req, res, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong. Try again.' : error.message });
  });
  return app;
}
