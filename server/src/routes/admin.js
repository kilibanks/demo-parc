import { Router } from 'express';
import { authenticate, requireRole } from '../auth.js';
import { query } from '../db.js';

export const adminRoutes = Router();
adminRoutes.use(authenticate, requireRole('admin'));

adminRoutes.get('/overview', async (_req, res) => {
  const [metrics] = await query(`
    SELECT
      (SELECT count(*)::int FROM parcels WHERE created_at >= date_trunc('day', now())) AS today,
      (SELECT count(*)::int FROM parcels WHERE status = 'in_transit') AS "inTransit",
      (SELECT count(*)::int FROM parcels WHERE status = 'collected') AS delivered,
      (SELECT count(*)::int FROM parcels WHERE status = 'cancelled' AND created_at >= now() - interval '7 days') AS issues
  `);
  const users = await query(`
    SELECT id, name, phone, role
    FROM users
    ORDER BY role, name
  `);
  const recent = await query(`
    SELECT id, description, origin, destination, status
    FROM parcels
    ORDER BY created_at DESC
    LIMIT 8
  `);
  const issues = await query(`
    SELECT id, label, description
    FROM (
      SELECT id, ('Parcel #' || id) AS label, ('Cancelled shipment from ' || origin || ' to ' || destination) AS description
      FROM parcels
      WHERE status = 'cancelled'
      UNION ALL
      SELECT id, ('Parcel #' || id) AS label, ('Parcel is delayed on route') AS description
      FROM parcels
      WHERE status = 'in_transit'
      AND id IN (SELECT p.id FROM parcels p JOIN trips t ON t.id = p.trip_id
                 WHERE t.eta < now())
    ) open_issues
    ORDER BY id DESC
    LIMIT 20
  `);
  res.json({ metrics, users, recent, issues });
});
