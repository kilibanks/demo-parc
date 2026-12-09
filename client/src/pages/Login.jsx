import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { formValues, useAction } from '../hooks.js';
import { Feedback, Input } from '../components/ui.jsx';

export default function Login({ onSignedIn }) {
  const action = useAction();
  const submit = (event) => {
    event.preventDefault();
    const values = formValues(event.target);
    action.run(async () => onSignedIn(await api.post('/auth/login', values)));
  };
  return (
    <div className="narrow">
      <h1>Log in</h1>
      <form onSubmit={submit} className="panel">
        <Input label="Phone number" name="phone" type="tel" required placeholder="0712 345 678" autoComplete="username" />
        <Input label="Password" name="password" type="password" required autoComplete="current-password" />
        <button disabled={action.busy}>Log in</button>
        <Feedback error={action.error} />
      </form>
      <p>New here? <Link to="/register">Create an account</Link> to send or receive parcels.</p>
    </div>
  );
}
