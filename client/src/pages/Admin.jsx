import { useSearchParams } from 'react-router-dom';
import { usePoll } from '../hooks.js';
import { api } from '../api.js';
import { Feedback } from '../components/ui.jsx';

export default function Admin() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'overview';
  const { data, error } = usePoll(() => api.get('/admin/overview'), []);

  return (
    <div className="admin-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Operations</p>
          <h1>Administration</h1>
        </div>
        <div className="segment" aria-label="Admin sections">
          <button className={tab === 'overview' ? 'on' : ''} onClick={() => setParams({})}>Overview</button>
          <button className={tab === 'users' ? 'on' : ''} onClick={() => setParams({ tab: 'users' })}>Users</button>
          <button className={tab === 'issues' ? 'on' : ''} onClick={() => setParams({ tab: 'issues' })}>Issues</button>
        </div>
      </header>
      <Feedback error={error} />
      {tab === 'users' ? (
        <section className="panel table-panel">
          <h2>People and roles</h2>
          <div className="user-table">
            {(data?.users || []).map((u) => (
              <div className="user-row" key={u.id}>
                <span className="avatar">{u.name.charAt(0)}</span>
                <div><strong>{u.name}</strong><small>{u.phone}</small></div>
                <span className={`role-pill ${u.role}`}>{u.role}</span>
              </div>
            ))}
            {!data?.users?.length && <p className="muted">No users found.</p>}
          </div>
        </section>
      ) : tab === 'issues' ? (
        <section className="panel">
          <h2>Open issues</h2>
          {data?.issues?.length ? data.issues.map((issue) => (
            <div className="issue-row" key={issue.id}><span className="issue-dot" /><div><strong>{issue.label}</strong><small>{issue.description}</small></div></div>
          )) : <p className="empty">There are no open issues.</p>}
        </section>
      ) : (
        <>
          <div className="metric-grid">
            <article><span>Parcels today</span><strong>{data?.metrics?.today ?? 0}</strong><small>Across all routes</small></article>
            <article><span>In transit</span><strong>{data?.metrics?.inTransit ?? 0}</strong><small>Moving now</small></article>
            <article><span>Delivered</span><strong>{data?.metrics?.delivered ?? 0}</strong><small>Completed parcels</small></article>
            <article><span>Open issues</span><strong>{data?.metrics?.issues ?? 0}</strong><small>Need attention</small></article>
          </div>
          <section className="panel">
            <h2>Recent operation</h2>
            <div className="admin-list">
              {(data?.recent || []).map((p) => (
                <div className="admin-list-row" key={p.id}>
                  <span className="avatar"><span>#{p.id}</span></span>
                  <div><strong>{p.description}</strong><small>{p.origin} to {p.destination}</small></div>
                  <span className="status-pill">{p.status.replace('_', ' ')}</span>
                </div>
              ))}
              {!data?.recent?.length && <p className="muted">No recent parcels.</p>}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
