import { useState } from 'react';
import { api } from '../api.js';
import { when } from '../format.js';
import { useAction, usePoll } from '../hooks.js';
import { Feedback } from './ui.jsx';

const PRIVACY = { sender: 'Only sender and transporter', receiver: 'Only receiver and transporter' };

export default function Chat({ parcelId, as }) {
  const { data, error, reload } = usePoll(() => api.get(`/parcels/${parcelId}/messages`), [parcelId], 8000);
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState('all');
  const [isPrivate, setPrivate] = useState(false);
  const action = useAction();
  const transporter = as === 'transporter';

  const send = (event) => {
    event.preventDefault();
    action.run(async () => {
      await api.post(`/parcels/${parcelId}/messages`, { body, audience, private: isPrivate, as });
      setBody('');
      await reload();
    });
  };

  return (
    <section className="chat">
      <h4>Messages</h4>
      {data?.messages.length === 0 && (
        <p className="muted">No messages yet. {transporter ? 'Write to the sender or receiver.' : 'Ask the transporter anything about this parcel.'}</p>
      )}
      <ul>
        {data?.messages.map((m) => (
          <li key={m.id} className={m.mine ? 'mine' : m.authorRole}>
            <small>
              {m.mine ? 'You' : m.authorName}
              {!m.mine && m.authorRole !== 'system' && ` (${m.authorRole})`}, {when(m.createdAt)}
            </small>
            <p>{m.body}</p>
            {PRIVACY[m.audience] && <small>{PRIVACY[m.audience]}</small>}
          </li>
        ))}
      </ul>
      <form onSubmit={send}>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} required rows={2}
          aria-label="Your message" placeholder="Write a message" />
        <div className="row">
          {transporter ? (
            <select value={audience} onChange={(e) => setAudience(e.target.value)} aria-label="Send to">
              <option value="all">To sender and receiver</option>
              <option value="sender">To sender only</option>
              <option value="receiver">To receiver only</option>
            </select>
          ) : (
            <label className="check">
              <input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} />
              Only the transporter can see this
            </label>
          )}
          <button disabled={action.busy}>Send message</button>
        </div>
      </form>
      <Feedback error={action.error || error} />
    </section>
  );
}
