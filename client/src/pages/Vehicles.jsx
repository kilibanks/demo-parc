// The transporter's page for vehicles: departures, loading, delays, arrivals and bulk messages.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { localInput, STATUS, TRIP_STATUS, when } from '../format.js';
import { formValues, useAction, usePoll } from '../hooks.js';
import { Feedback, Field, Input, Plate, TownInput } from '../components/ui.jsx';

const inHours = (h) => localInput(Date.now() + h * 3_600_000);

export default function Vehicles() {
  const { data, error, reload } = usePoll(() => api.get('/transport/trips'));
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const selected = Number(params.get('trip')) || data?.trips[0]?.id;
  const select = (id) => { setParams({ trip: id }); setAdding(false); };
  // Pin the first trip, so the view does not jump when the list re-orders after a status change.
  useEffect(() => {
    if (!params.get('trip') && selected) setParams({ trip: selected }, { replace: true });
  }, [params, selected, setParams]);

  return (
    <>
      <div className="title-row">
        <h1>Vehicles</h1>
        <button onClick={() => setAdding(true)}>Add a trip</button>
      </div>
      <Feedback error={error} />
      {adding && <TripForm onClose={() => setAdding(false)} onSaved={(t) => { reload(); select(t.id); }} />}
      {data?.trips.length === 0 && !adding && <p className="empty">No trips yet. Add a trip, then load parcels on it.</p>}
      {data?.trips.length > 0 && (
        <div className="split">
          <ul className="board">
            {data.trips.map((t) => (
              <li key={t.id}>
                <button className={t.id === selected ? 'on' : ''} onClick={() => select(t.id)}>
                  <Plate reg={t.vehicleReg} />
                  <strong>{t.origin} to {t.destination}</strong>
                  <small>{TRIP_STATUS[t.status]}, leaves {when(t.departsAt)}</small>
                  <small>{t.parcelCount} {t.parcelCount === 1 ? 'parcel' : 'parcels'}
                    {t.delay && <span className="badge bad">Late</span>}</small>
                </button>
              </li>
            ))}
          </ul>
          {selected && <Trip key={selected} id={selected} refreshList={reload} />}
        </div>
      )}
    </>
  );
}

function TripForm({ onSaved, onClose }) {
  const action = useAction();
  const submit = (event) => {
    event.preventDefault();
    const v = formValues(event.target);
    action.run(async () => {
      const { trip } = await api.post('/transport/trips', {
        ...v, departsAt: new Date(v.departsAt).toISOString(), eta: new Date(v.eta).toISOString(),
      });
      onSaved(trip);
    });
  };
  return (
    <form className="panel" onSubmit={submit}>
      <h2>Add a trip</h2>
      <div className="grid">
        <Input label="Vehicle registration" name="vehicleReg" required maxLength={15} placeholder="KDA 123A" />
        <Input label="Driver name" name="driverName" required maxLength={80} />
        <Input label="Driver phone (optional)" name="driverPhone" type="tel"
          hint="Senders and receivers can see this." />
        <span />
        <TownInput label="From" name="origin" />
        <TownInput label="To" name="destination" />
        <Input label="Leaves at" name="departsAt" type="datetime-local" required defaultValue={inHours(1)} />
        <Input label="Expected to arrive at" name="eta" type="datetime-local" required defaultValue={inHours(4)} />
      </div>
      <div className="row">
        <button disabled={action.busy}>Save trip</button>
        <button type="button" className="secondary" onClick={onClose}>Close</button>
      </div>
      <Feedback error={action.error} />
    </form>
  );
}

function Trip({ id, refreshList }) {
  const trip = usePoll(() => api.get(`/transport/trips/${id}`), [id]);
  const waiting = usePoll(() => api.get('/transport/parcels?status=received'), [id]);
  const action = useAction();
  const [delaying, setDelaying] = useState(false);

  const refresh = () => Promise.all([trip.reload(), waiting.reload(), refreshList()]);
  const act = (work, success, question) => {
    if (question && !window.confirm(question)) return;
    action.run(async () => { await work(); await refresh(); }, success);
  };

  if (!trip.data) return <div>{trip.error ? <Feedback error={trip.error} /> : <p className="muted">Loading trip</p>}</div>;
  const { trip: t, parcels } = trip.data;
  const path = `/transport/trips/${t.id}`;
  const active = ['scheduled', 'in_transit'].includes(t.status);
  const loadable = [...(waiting.data?.parcels ?? [])]
    .sort((a, b) => (b.destination.toLowerCase() === t.destination.toLowerCase())
      - (a.destination.toLowerCase() === t.destination.toLowerCase()));

  return (
    <div>
      <section className="panel">
        <div className="ticket-head">
          <div>
            <h2>{t.origin} to {t.destination}</h2>
            <p className="muted">{TRIP_STATUS[t.status]}. Driver {t.driverName} {t.driverPhone}</p>
          </div>
          <Plate reg={t.vehicleReg} />
        </div>
        <dl>
          <div><dt>Leaves</dt><dd>{when(t.departsAt)}</dd></div>
          <div><dt>Expected arrival</dt><dd>{when(t.eta)}
            {t.eta !== t.originalEta && <small> (first planned {when(t.originalEta)})</small>}</dd></div>
        </dl>
        {t.delay && <p className="delay" role="alert">{t.delay.message}</p>}
        {active && (
          <div className="row">
            {t.status === 'scheduled' && (
              <button disabled={action.busy} onClick={() => act(() => api.post(`${path}/depart`),
                'Marked as left. Senders and receivers were texted.', `Has ${t.vehicleReg} left ${t.origin}?`)}>
                Mark as left
              </button>
            )}
            {t.status === 'in_transit' && (
              <button disabled={action.busy} onClick={() => act(() => api.post(`${path}/arrive`),
                'Marked as arrived. Receivers were told to collect.', `Has ${t.vehicleReg} arrived in ${t.destination}?`)}>
                Mark as arrived
              </button>
            )}
            <button className="warn" onClick={() => setDelaying(!delaying)}>Report a delay</button>
            {t.status === 'scheduled' && (
              <button className="danger" disabled={action.busy} onClick={() => act(() => api.post(`${path}/cancel`),
                'Trip cancelled. Its parcels are back at the office.', 'Cancel this trip and unload its parcels?')}>
                Cancel trip
              </button>
            )}
          </div>
        )}
        {delaying && active && (
          <form className="sub" onSubmit={(e) => {
            e.preventDefault();
            const v = formValues(e.target);
            act(async () => {
              await api.post(`${path}/delay`, { reason: v.reason, eta: new Date(v.eta).toISOString() });
              setDelaying(false);
            }, 'Delay reported. Senders and receivers were texted.');
          }}>
            <Input label="Reason" name="reason" required maxLength={200} placeholder="Traffic at Kinungi" />
            <Input label="New expected arrival" name="eta" type="datetime-local" required
              defaultValue={localInput(Math.max(new Date(t.eta), Date.now()) + 3_600_000)} />
            <button className="warn" disabled={action.busy}>Send delay notice</button>
          </form>
        )}
        <Feedback error={action.error} done={action.done} />
      </section>

      {parcels.some((p) => p.status !== 'collected') && <Broadcast tripId={t.id} onSent={waiting.reload} />}

      <section className="panel">
        <h2>On this vehicle</h2>
        {parcels.length === 0 && <p className="muted">No parcels loaded.</p>}
        <ul className="rows">
          {parcels.map((p) => (
            <li key={p.id}>
              <div>
                <strong>{p.label} {p.description}</strong>
                <small>{p.senderName} to {p.receiverName} in {p.destination}. {STATUS[p.status]}</small>
              </div>
              <div className="row">
                <Link to={`/transport/parcels?open=${p.id}`}>Open
                  {p.unread > 0 && <span className="badge">{p.unread} new</span>}</Link>
                {t.status === 'scheduled' && (
                  <button className="secondary" onClick={() => act(() => api.delete(`${path}/parcels/${p.id}`))}>Unload</button>
                )}
              </div>
            </li>
          ))}
        </ul>
        {t.status === 'scheduled' && (
          loadable.length > 0 ? (
            <form className="sub" onSubmit={(e) => {
              e.preventDefault();
              const { parcelId } = formValues(e.target);
              e.target.reset();
              act(() => api.post(`${path}/parcels`, { parcelId }));
            }}>
              <Field label="Load a parcel from the office">
                <select name="parcelId" required defaultValue="">
                  <option value="" disabled>Choose a parcel</option>
                  {loadable.map((p) => (
                    <option key={p.id} value={p.id}>{p.label} to {p.destination}: {p.description}</option>
                  ))}
                </select>
              </Field>
              <button disabled={action.busy}>Load parcel</button>
            </form>
          ) : (
            <p className="muted">No parcels are waiting at the office. <Link to="/transport/parcels">Record a parcel</Link></p>
          )
        )}
      </section>
    </div>
  );
}

function Broadcast({ tripId, onSent }) {
  const action = useAction();
  const [result, setResult] = useState('');
  const submit = (event) => {
    event.preventDefault();
    const form = event.target;
    setResult('');
    action.run(async () => {
      const r = await api.post(`/transport/trips/${tripId}/broadcast`, formValues(form));
      form.reset();
      setResult(`Message sent to ${r.people} ${r.people === 1 ? 'person' : 'people'} about ${r.parcels} ${r.parcels === 1 ? 'parcel' : 'parcels'}.`);
      onSent();
    });
  };
  return (
    <form className="panel" onSubmit={submit}>
      <h2>Message everyone on this vehicle</h2>
      <Field label="Message">
        <textarea name="body" required maxLength={300} rows={3} />
      </Field>
      <div className="row">
        <select name="audience" aria-label="Send to">
          <option value="all">Senders and receivers</option>
          <option value="senders">Senders only</option>
          <option value="receivers">Receivers only</option>
        </select>
        <button disabled={action.busy}>Send to all</button>
      </div>
      <Feedback error={action.error} done={result} />
    </form>
  );
}
