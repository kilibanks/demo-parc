import { useState } from 'react';
import { api } from '../api.js';
import { formValues, useAction } from '../hooks.js';
import { Feedback, Input } from '../components/ui.jsx';

export default function Register({ onSignedIn }) {
  const [pending, setPending] = useState(null);
  const action = useAction();

  const start = (event) => {
    event.preventDefault();
    const values = formValues(event.target);
    action.run(async () => setPending(await api.post('/auth/register', values)));
  };
  const verify = (event) => {
    event.preventDefault();
    const { code } = formValues(event.target);
    action.run(async () =>
      onSignedIn(await api.post('/auth/verify', { registrationId: pending.registrationId, code })));
  };

  return (
    <div className="narrow">
      <h1>Create account</h1>
      {!pending ? (
        <form key="start" onSubmit={start} className="panel">
          <Input label="Your name" name="name" required maxLength={80} autoComplete="name" />
          <Input label="Phone number" name="phone" type="tel" required placeholder="0712 345 678"
            hint="Parcels sent to or from this number will show in your account." />
          <Input label="Password" name="password" type="password" required minLength={8} maxLength={72}
            autoComplete="new-password" hint="At least 8 characters." />
          <button disabled={action.busy}>Send me a code</button>
          <Feedback error={action.error} />
        </form>
      ) : (
        <form key="verify" onSubmit={verify} className="panel">
          <p>We sent a 6-digit code to {pending.phone}.</p>
          <Input label="Verification code" name="code" required inputMode="numeric" pattern="\d{6}" maxLength={6}
            autoComplete="one-time-code" />
          <button disabled={action.busy}>Confirm and create account</button>
          <button type="button" className="link" onClick={() => setPending(null)}>Start again</button>
          <Feedback error={action.error} />
        </form>
      )}
      <p className="muted">Transport companies get staff accounts from the system administrator.</p>
    </div>
  );
}
