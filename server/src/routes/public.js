// No-login routes.
import { Router } from 'express';
import { one, query } from '../db.js';
import { limit } from '../auth.js';
import { PARCEL_SELECT, listEvents, presentParcel } from '../domain.js';
import { fail, normaliseTrackingCode } from '../util.js';

export const publicRoutes = Router();

publicRoutes.get('/companies', async (_req, res) => {
  res.json({ companies: await query('SELECT id, name FROM companies ORDER BY name') });
});

// POST keeps the code out of web server logs and browser history.
publicRoutes.post('/track', limit(30, 10), async (req, res) => {
  const code = normaliseTrackingCode(req.body.code) || fail(400, 'A tracking code looks like MZ-ABCD-2345.');
  const row = await one(`${PARCEL_SELECT} WHERE p.tracking_code = $1`, [code]);
  if (!row) fail(404, 'No parcel has that tracking code. Check it and try again.');
  const p = presentParcel(row);
  const events = (await listEvents(row.id))
    // Names and internal security notes stay private.
    .map((e) => ({ ...e, description: e.description.replace(/^Collected by .*/, 'Collected.') }))
    .filter((e) => !/wrong tracking code|Cancelled by the transporter/.test(e.description));
  res.json({
    parcel: {
      label: p.label, company: p.company, origin: p.origin, destination: p.destination, status: p.status,
      delay: p.delay,
      trip: p.trip && { vehicleReg: p.trip.vehicleReg, status: p.trip.status, eta: p.trip.eta },
    },
    events,
  });
});
