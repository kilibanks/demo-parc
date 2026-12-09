import { useState } from 'react';
import { api } from '../api.js';
import { formValues, useAction } from '../hooks.js';
import { Feedback, Plate } from '../components/ui.jsx';
import RouteStrip from '../components/Route.jsx';
import History from '../components/History.jsx';

export default function Track() {
  const [result, setResult] = useState(null);
  const action = useAction();

  const search = (event) => {
    event.preventDefault();
    const { code } = formValues(event.target);
    setResult(null);
    action.run(async () => setResult(await api.post('/public/track', { code })));
  };

  const p = result?.parcel;
  return (
    <div className="narrow">
      <h1>Where is your parcel?</h1>
      <p>Enter the tracking code from your text message.</p>
      <form onSubmit={search} className="track">
        <input name="code" required placeholder="MZ-XXXX-XXXX" aria-label="Tracking code" maxLength={20}
          autoCapitalize="characters" autoComplete="off" />
        <button disabled={action.busy}>Track parcel</button>
      </form>
      <Feedback error={action.error} />
      {p && (
        <article className="ticket">
          <div className="ticket-head">
            <h3>Parcel {p.label} with {p.company}</h3>
            {p.trip && <Plate reg={p.trip.vehicleReg} />}
          </div>
          <RouteStrip {...p} eta={p.trip?.eta} />
          <History events={result.events} />
        </article>
      )}
    </div>
  );
}
