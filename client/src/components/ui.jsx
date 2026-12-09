import { TOWNS } from '../format.js';

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export const Input = ({ label, hint, ...props }) => (
  <Field label={label} hint={hint}><input {...props} /></Field>
);

export const TownInput = (props) => <Input list="towns" maxLength={60} required {...props} />;

export const TownList = () => (
  <datalist id="towns">{TOWNS.map((t) => <option key={t} value={t} />)}</datalist>
);

export function Feedback({ error, done }) {
  return (
    <>
      {error && <p className="note bad" role="alert">{error}</p>}
      {done && <p className="note good" role="status">{done}</p>}
    </>
  );
}

export const Plate = ({ reg }) => <span className="plate">{reg}</span>;
