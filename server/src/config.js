import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

export const config = {
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  port: Number(process.env.PORT || 4000),
  isTest: process.env.NODE_ENV === 'test',
  sms: {
    provider: process.env.SMS_PROVIDER || 'console',
    username: process.env.AT_USERNAME || 'sandbox',
    apiKey: process.env.AT_API_KEY || '',
    senderId: process.env.AT_SENDER_ID || '',
  },
};

if (!config.databaseUrl) throw new Error('DATABASE_URL is missing. Run `npm run env` and edit .env.');
if (!config.jwtSecret || config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET is missing or shorter than 32 characters. Run `npm run env`.');
}
