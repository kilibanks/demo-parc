// The sender's page and the receiver's page.
import { useState } from 'react';
import { api } from '../api.js';
import { formValues, useAction, usePoll } from '../hooks.js';
import { Feedback, Field, Input, Plate, TownInput } from '../components/ui.jsx';
import RouteStrip from '../components/Route.jsx';
import Chat from '../components/Chat.jsx';
import History from '../components/History.jsx';

export default function MyParcels({ as }) {
  const sending = as === 'sender';
  const { data, error, reload } = usePoll(() => api.get(`/my/parcels?as=${as}`), [as]);
  const [booking, setBooking] = useState(false);
  const [booked, setBooked] = useState('');

  return (
    <div className="medium">
      <div className="title-row">
        <h1>{sending ? 'Parcels you are sending' : 'Parcels coming to you'}</h1>
        {sending && !booking && <button onClick={() => { setBooking(true); setBooked(''); }}>Book a parcel</button>}
      </div>
      {booking && (
        <BookingForm
          onClose={() => setBooking(false)}
          onBooked={(p) => {
            setBooking(false);
            setBooked(`Parcel ${p.label} booked. Take it to ${p.company} in ${p.origin} and quote ${p.label}.`);
            reload();
          }}
        />
      )}
      <Feedback error={error} done={booked} />
      {!data && !error && <p className="muted">Loading parcels</p>}
      {data?.parcels.length === 0 && !booking && (
        <p className="empty">
          {sending
            ? 'You have not sent any parcels. Book one here, or hand it in at a transporter’s office using this phone number.'
            : 'Nothing is on the way. Parcels sent to your phone number will appear here.'}
        </p>
      )}
      {data?.parcels.map((p) => <Ticket key={p.id} parcel={p} as={as} reload={reload} />)}
    </div>
  );
}

function Ticket({ parcel: p, as, reload }) {
  const [open, setOpen] = useState(false);
  const sending = as === 'sender';
  const closed = ['collected', 'cancelled'].includes(p.status);
  return (
    <article className={`ticket ${closed ? 'closed' : ''}`}>
      <div className="ticket-head">
        <div>
          <h3>{p.description}</h3>
          <p className="muted">
            {p.label}, {sending ? `to ${p.receiverName}` : `from ${p.senderName}`}, with {p.company}
          </p>
        </div>
        {p.trip && <Plate reg={p.trip.vehicleReg} />}
      </div>
      <RouteStrip {...p} eta={p.trip?.eta} />
      {!closed && (
        <div className="stub">
          <div>
            <small>Tracking code</small>
            <code>{p.trackingCode}</code>
          </div>
          <p>{sending
            ? 'Share only with your receiver.'
            : 'Give this to the clerk only when the parcel is in front of you.'}</p>
        </div>
      )}
      <button className="secondary" aria-expanded={open} onClick={() => { setOpen(!open); if (open) reload(); }}>
        {open ? 'Close' : 'Details and messages'}
        {!open && p.unread > 0 && <span className="badge">{p.unread} new</span>}
      </button>
      {open && <Details parcel={p} as={as} reload={reload} />}
    </article>
  );
}

function Details({ parcel: p, as, reload }) {
  const { data } = usePoll(() => api.get(`/my/parcels/${p.id}`), [p.id, p.status]);
  const action = useAction();
  const cancel = () => {
    if (!window.confirm(`Cancel the booking for parcel ${p.label}?`)) return;
    action.run(async () => { await api.post(`/my/parcels/${p.id}/cancel`); await reload(); });
  };
  return (
    <div className="details">
      <dl>
        <div><dt>Sender</dt><dd>{p.senderName}, {p.senderPhone}</dd></div>
        <div><dt>Receiver</dt><dd>{p.receiverName}, {p.receiverPhone}</dd></div>
        {p.fee != null && <div><dt>Fee</dt><dd>KES {p.fee} ({p.paid ? 'paid' : 'not paid'})</dd></div>}
        {p.trip?.driverName && <div><dt>Driver</dt><dd>{p.trip.driverName} {p.trip.driverPhone}</dd></div>}
        {p.collectedBy && <div><dt>Collected by</dt><dd>{p.collectedBy}</dd></div>}
      </dl>
      <Chat parcelId={p.id} as={as} />
      <History events={data?.events} />
      {as === 'receiver' && p.status === 'arrived' && (
        <button onClick={() => action.run(async () => {
          await api.post(`/my/parcels/${p.id}/confirm`);
          await reload();
        }, 'Delivery confirmed.')} disabled={action.busy}>Confirm delivery</button>
      )}
      {as === 'sender' && p.status === 'booked' && (
        <button className="danger" onClick={cancel} disabled={action.busy}>Cancel booking</button>
      )}
      <Feedback error={action.error} />
    </div>
  );
}

function BookingForm({ onBooked, onClose }) {
  const { data } = usePoll(() => api.get('/public/companies'), [], 60000);
  const action = useAction();
  const submit = (event) => {
    event.preventDefault();
    const values = formValues(event.target);
    action.run(async () => onBooked((await api.post('/my/parcels', values)).parcel));
  };
  return (
    <form className="panel" onSubmit={submit}>
      <h2>Book a parcel</h2>
      <div className="grid">
        <Field label="Transporter">
          <select name="companyId" required defaultValue="">
            <option value="" disabled>Choose a transporter</option>
            {data?.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Input label="What is in the parcel?" name="description" required maxLength={200} />
        <TownInput label="From" name="origin" />
        <TownInput label="To" name="destination" />
        <Input label="Receiver name" name="receiverName" required maxLength={80} />
        <Input label="Receiver phone" name="receiverPhone" type="tel" required placeholder="0712 345 678" />
        <Input label="Weight in kg (optional)" name="weightKg" type="number" min="0" step="0.1" />
        <Input label="Value in KES (optional)" name="declaredValue" type="number" min="0" step="1" />
      </div>
      <div className="row">
        <button disabled={action.busy}>Book parcel</button>
        <button type="button" className="secondary" onClick={onClose}>Close</button>
      </div>
      <Feedback error={action.error} />
    </form>
  );
}
