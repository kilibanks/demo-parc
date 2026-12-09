// Tells clients when a vehicle is late, even if the transporter has not reported it.
import { transaction } from './db.js';
import { addEvent, addSystemMessage, smsPeople } from './domain.js';
import { when } from './util.js';

export async function notifyOverdueTrips() {
  const late = await transaction(async (tx) => {
    // Claiming the rows with UPDATE ensures each late trip is announced only once.
    const trips = await tx.query(
      `UPDATE trips SET overdue_notified_at = now()
        WHERE status IN ('scheduled', 'in_transit') AND eta < now() AND overdue_notified_at IS NULL
        RETURNING *`);
    const result = [];
    for (const trip of trips) {
      const parcels = await tx.query(`SELECT * FROM parcels WHERE trip_id = $1 AND status <> 'collected'`,
        [trip.id]);
      const note = `Running late. Arrival was expected ${when(trip.eta)}. We will update you.`;
      for (const p of parcels) {
        await addEvent(tx, p.id, note);
        await addSystemMessage(tx, p.id, note);
      }
      result.push({ trip, parcels });
    }
    return result;
  });
  for (const { trip, parcels } of late) {
    smsPeople(parcels, 'all', (labels) =>
      `Mzigo: parcel ${labels} to ${trip.destination} is running late. It was expected ${when(trip.eta)}. We will update you.`);
  }
  return late.length;
}
