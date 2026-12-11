import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from './api.js';
import { TownList } from './components/ui.jsx';
import Track from './pages/Track.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import MyParcels from './pages/MyParcels.jsx';
import Vehicles from './pages/Vehicles.jsx';
import Parcels from './pages/Parcels.jsx';
import Admin from './pages/Admin.jsx';

const home = (user) =>
  user.role === 'transporter' ? '/transport' :
  user.role === 'admin' ? '/admin' : '/sending';

const Icon = ({ name, size = 20 }) => {
  const paths = {
    box: <><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></>,
    truck: <><path d="M3 6h11v10H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="18" cy="17" r="2"/></>,
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1116 0z"/><circle cx="12" cy="10" r="2"/></>,
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></>,
    users: <><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></>,
    list: <><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3" cy="6" r="1"/><circle cx="3" cy="12" r="1"/><circle cx="3" cy="18" r="1"/></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3"/><path d="M15 3h5v18h-5"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
};

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(getToken()));
  const navigate = useNavigate();

  useEffect(() => {
    if (!getToken()) return;
    api.get('/auth/me').then((d) => setUser(d.user)).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const signedIn = ({ token, user: next }) => {
    setToken(token);
    setUser(next);
    navigate(home(next));
  };
  const signOut = () => {
    setToken(null);
    setUser(null);
    navigate('/');
  };

  if (loading) return <p className="page muted">Loading</p>;

  const only = (role, element) => {
    if (!user) return <Navigate to="/login" replace />;
    return user.role === role ? element : <Navigate to={home(user)} replace />;
  };

  return (
    <>
      {user ? (
        <div className="app-shell">
          <aside className="sidebar">
            <Link to="/" className="brand"><span className="brand-mark"><Icon name="box" size={23} /></span>Mzigo</Link>
            <nav className="side-nav" aria-label="Main navigation">
              {user.role === 'customer' && (
                <>
                  <NavLink to="/sending"><Icon name="box" /> <span>My shipments</span></NavLink>
                  <NavLink to="/receiving"><Icon name="pin" /> <span>Incoming parcels</span></NavLink>
                </>
              )}
              {user.role === 'transporter' && (
                <>
                  <NavLink to="/transport" end><Icon name="truck" /> <span>Today's route</span></NavLink>
                  <NavLink to="/transport/parcels"><Icon name="list" /> <span>All parcels</span></NavLink>
                </>
              )}
              {user.role === 'admin' && (
                <>
                  <NavLink to="/admin" end><Icon name="shield" /> <span>Overview</span></NavLink>
                  <NavLink to="/admin?tab=users"><Icon name="users" /> <span>Users & roles</span></NavLink>
                  <NavLink to="/admin?tab=issues"><Icon name="box" /> <span>Open issues</span></NavLink>
                </>
              )}
            </nav>
            <button className="sidebar-user" onClick={signOut} title="Log out">
              <span className="avatar">{(user.name || user.company || 'M').charAt(0)}</span>
              <span><strong>{user.name || user.company}</strong><small>{user.role === 'customer' ? 'Sender / Receiver' : user.role}</small></span>
              <Icon name="logout" size={18} />
            </button>
          </aside>
          <main className="main-content">
            <TownList />
            <Routes>
              <Route path="/" element={<Navigate to={home(user)} replace />} />
              <Route path="/sending" element={only('customer', <MyParcels key="s" as="sender" />)} />
              <Route path="/receiving" element={only('customer', <MyParcels key="r" as="receiver" />)} />
              <Route path="/transport" element={only('transporter', <Vehicles />)} />
              <Route path="/transport/parcels" element={only('transporter', <Parcels />)} />
              <Route path="/admin" element={only('admin', <Admin />)} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      ) : (
        <main className="auth-shell">
          <div className="auth-brand"><span className="brand-mark"><Icon name="box" size={24} /></span><strong>Mzigo</strong></div>
          <Routes>
            <Route path="/" element={<Track />} />
            <Route path="/login" element={<Login onSignedIn={signedIn} />} />
            <Route path="/register" element={<Register onSignedIn={signedIn} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      )}
    </>
  );
}
