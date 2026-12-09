// The transporter's parcel register: record, receive, hand over and message.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, downloadRegister } from '../api.js';
import { STATUS, when } from '../format.js';
import { formValues, useAction, usePoll } from '../hooks.js';
import { Feedback, Input, Plate, TownInput } from '../components/ui.jsx';
import Chat from '../components/Chat.jsx';
import History from '../components/History.jsx';

export default function Parcels() {
  const [params, setParams] = useSearchParams();
  const open = Number(params.get('open')) || null;
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState('');
  const list = usePoll(() => api.get(`/transport/parcels?search=${encodeURIComponent(search)}`), [search]);
  const download = useAction();

  return (
    <>
      <div className="title-row">
        <h1>Parcels</h1>
        <div className="row">
          <button className="secondary" onClick={() => download.run(downloadRegister)}>Download register</button>
          <button onClick={() => { setAdding(true); setSaved(''); }}>Record a parcel</button>
        </div>
      </div>
      {adding && (
        <RecordForm onClose={() => setAdding(false)} onSaved={(p) => {
          setAdding(false);
          setSaved(`Saved. Write ${p.label} on the parcel. The tracking code was texted to the sender and receiver.`);
          list.reload();
        }} />
      )}
      <Feedback error={list.error || download.error} done={saved} />
      {open && <OpenParcel key={open} id={open} refreshList={list.reload} onClose={() => { setParams({}); list.reload(); }} />}
      <form className="track" onSubmit={(e) => { e.preventDefault(); setSearch(formValues(e.target).search.trim()); }}>
        <input name="search" aria-label="Search parcels" placeholder="Parcel number, phone or name" maxLength={60} />
        <button className="secondary">Search</button>
      </form>
      {list.data?.parcels.length === 0 && (
        <p className="empty">{search ? 'No parcel matches that search.' : 'No parcels yet. Record the first one.'}</p>
      )}
      <ul className="rows panel-list">
        {list.data?.parcels.map((p) => (
          <li key={p.id} className={open === p.id ? 'on' : ''}>
            <div>
              <strong>{p.label} {p.description}</strong>
              <small>{p.senderName} to {p.receiverName}, {p.origin} to {p.destination}</small>
              <small>{STATUS[p.status]}{p.trip && ` (${p.trip.vehicleReg})`}
                {p.delay && <span className="badge bad">Late</span>}</small>
            </div>
            <button className="secondary" onClick={() => { setParams({ open: p.id }); window.scrollTo({ top: 0 }); }}>
              Open{p.unread > 0 && <span className="badge">{p.unread} new</span>}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function RecordForm({ onSaved, onClose }) {
  const action = useAction();
  const submit = (event) => {
    event.preventDefault();
    const v = formValues(event.target);
    action.run(async () => onSaved((await api.post('/transport/parcels', { ...v, paid: v.paid === 'on' })).parcel));
  };
  return (
    <form className="panel" onSubmit={submit}>
      <h2>Record a parcel</h2>
      <div className="grid">
        <Input label="Sender name" name="senderName" required maxLength={80} />
        <Input label="Sender phone" name="senderPhone" type="tel" required placeholder="0712 345 678" />
        <Input label="Receiver name" name="receiverName" required maxLength={80} />
        <Input label="Receiver phone" name="receiverPhone" type="tel" required placeholder="0712 345 678" />
        <TownInput label="From" name="origin" />
        <TownInput label="To" name="destination" />
        <Input label="Contents" name="description" required maxLength={200} />
        <Input label="Weight in kg (optional)" name="weightKg" type="number" min="0" step="0.1" />
        <Input label="Value in KES (optional)" name="declaredValue" type="number" min="0" step="1" />
        <Input label="Fee in KES" name="fee" type="number" min="0" step="1" required />
      </div>
      <label className="check"><input type="checkbox" name="paid" /> Fee has been paid</label>
      <div className="row">
        <button disabled={action.busy}>Save parcel</button>
        <button type="button" className="secondary" onClick={onClose}>Close</button>
      </div>
      <Feedback error={action.error} />
    </form>
  );
}

function OpenParcel({ id, refreshList, onClose }) {
  const { data, error, reload } = usePoll(() => api.get(`/transport/parcels/${id}`), [id]);
  const action = useAction();
  if (!data) return error ? <Feedback error={error} /> : <p className="muted">Loading parcel</p>;
  const { parcel: p, events } = data;
  const path = `/transport/parcels/${p.id}`;
  const act = (work, success) => action.run(async () => {
    try { await work(); } finally { await Promise.all([reload(), refreshList()]); }
  }, success);

  return (
    <section className="panel focus">
      <div className="ticket-head">
        <div>
          <h2>{p.label} {p.description}</h2>
          <p className="muted">{STATUS[p.status]}. {p.origin} to {p.destination}</p>
        </div>
        <div className="row">
          {p.trip && <Plate reg={p.trip.vehicleReg} />}
          <button className="secondary" onClick={onClose}>Close</button>
        </div>
      </div>
      {p.delay && <p className="delay">{p.delay.message}</p>}
      <dl>
        <div><dt>Sender</dt><dd>{p.senderName}, <a href={`tel:${p.senderPhone}`}>{p.senderPhone}</a></dd></div>
        <div><dt>Receiver</dt><dd>{p.receiverName}, <a href={`tel:${p.receiverPhone}`}>{p.receiverPhone}</a></dd></div>
        <div><dt>Fee</dt><dd>{p.fee == null ? 'Not set' : `KES ${p.fee}`} ({p.paid ? 'paid' : 'not paid'})</dd></div>
        {p.weightKg != null && <div><dt>Weight</dt><dd>{p.weightKg} kg</dd></div>}
        {p.declaredValue != null && <div><dt>Value</dt><dd>KES {p.declaredValue}</dd></div>}
        {p.trip && <div><dt>Expected arrival</dt><dd>{when(p.trip.eta)}</dd></div>}
        {p.collectedBy && <div><dt>Collected by</dt><dd>{p.collectedBy}, {when(p.collectedAt)}</dd></div>}
      </dl>

      {p.status === 'booked' && (
        <form className="sub" onSubmit={(e) => {
          e.preventDefault();
          const v = formValues(e.target);
          act(() => api.post(`${path}/receive`, { fee: v.fee, paid: v.paid === 'on' }),
            'Received. The receiver was texted the tracking code.');
        }}>
          <Input label="Fee in KES" name="fee" type="number" min="0" step="1" required />
          <label className="check"><input type="checkbox" name="paid" /> Paid</label>
          <button disabled={action.busy}>Receive parcel</button>
        </form>
      )}

      {p.status === 'arrived' && (
        <form className="sub" onSubmit={(e) => {
          e.preventDefault();
          const v = formValues(e.target);
          act(() => api.post(`${path}/collect`, v), 'Code correct. Hand over the parcel.');
        }}>
          {!p.paid && <p className="delay">The fee{p.fee != null && ` of KES ${p.fee}`} is not paid. Collect it before handing over.</p>}
          <Input label="Name of person collecting" name="collectedBy" required maxLength={80} />
          <Input label="Their tracking code" name="code" required maxLength={20} placeholder="MZ-XXXX-XXXX" autoComplete="off" />
          <button disabled={action.busy}>Check code and hand over</button>
        </form>
      )}

      <div className="row">
        {!p.paid && p.status !== 'cancelled' && p.status !== 'booked' && (
          <button className="secondary" disabled={action.busy}
            onClick={() => act(() => api.post(`${path}/paid`), 'Payment recorded.')}>Mark as paid</button>
        )}
        {!['collected', 'cancelled'].includes(p.status) && (
          <button className="secondary" disabled={action.busy}
            onClick={() => act(() => api.post(`${path}/resend-code`), 'Code texted again.')}>
            Text the code again
          </button>
        )}
        {['booked', 'received'].includes(p.status) && (
          <button className="danger" disabled={action.busy} onClick={() => {
            const reason = window.prompt('Why is this parcel being cancelled?');
            if (reason) act(() => api.post(`${path}/cancel`, { reason }), 'Parcel cancelled.');
          }}>Cancel parcel</button>
        )}
      </div>
      <Feedback error={action.error} done={action.done} />
      <Chat parcelId={p.id} as="transporter" />
      <History events={events} />
    </section>
  );
}
