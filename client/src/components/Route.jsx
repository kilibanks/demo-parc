import { STATUS, when } from '../format.js';

// Position follows the confirmed stage of the parcel. It is not live GPS.
const STAGE = { booked: 0, received: 0, loaded: 8, in_transit: 55, arrived: 100, collected: 100, cancelled: 0 };

export default function RouteStrip({ origin, destination, status, eta, delay }) {
  const at = STAGE[status] ?? 0;
  return (
    <div className={`route ${delay ? 'late' : ''} ${status}`}>
      <div className="route-ends"><strong>{origin}</strong><strong>{destination}</strong></div>
      <div className="route-line" aria-hidden="true">
        <i style={{ width: `${at}%` }} />
        <b style={{ left: `${at}%` }} />
      </div>
      <div className="route-meta">
        <span>{STATUS[status]}</span>
        <span>
          {eta && ['loaded', 'in_transit'].includes(status) && <>Expected <strong>{when(eta)}</strong></>}
          {['booked', 'received'].includes(status) && 'Arrival time appears once a vehicle is assigned'}
        </span>
      </div>
      {delay && <p className="delay" role="alert">{delay.message}</p>}
    </div>
  );
}
