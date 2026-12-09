import { when } from '../format.js';

export default function History({ events }) {
  if (!events) return <p className="muted">Loading history</p>;
  return (
    <section>
      <h4>History</h4>
      <ol className="history">
        {[...events].reverse().map((e, i) => (
          <li key={e.id ?? i}><time>{when(e.createdAt)}</time><span>{e.description}</span></li>
        ))}
      </ol>
    </section>
  );
}
