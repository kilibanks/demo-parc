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

const home = (user) => (user.role === 'transporter' ? '/transport' : '/sending');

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
      <header className="top">
        <div className="top-inner">
          <Link to="/" className="brand">Mzigo</Link>
          <nav>
            {user?.role === 'customer' && (<><NavLink to="/sending">Sending</NavLink><NavLink to="/receiving">Receiving</NavLink></>)}
            {user?.role === 'transporter' && (<><NavLink to="/transport" end>Vehicles</NavLink><NavLink to="/transport/parcels">Parcels</NavLink></>)}
            {!user && (<><NavLink to="/" end>Track</NavLink><NavLink to="/login">Log in</NavLink><NavLink to="/register">Create account</NavLink></>)}
          </nav>
          {user && (
            <div className="who">
              <span>{user.company || user.name}</span>
              <button className="link" onClick={signOut}>Log out</button>
            </div>
          )}
        </div>
      </header>
      <main className="page">
        <TownList />
        <Routes>
          <Route path="/" element={user ? <Navigate to={home(user)} replace /> : <Track />} />
          <Route path="/login" element={user ? <Navigate to={home(user)} replace /> : <Login onSignedIn={signedIn} />} />
          <Route path="/register" element={user ? <Navigate to={home(user)} replace /> : <Register onSignedIn={signedIn} />} />
          <Route path="/sending" element={only('customer', <MyParcels key="s" as="sender" />)} />
          <Route path="/receiving" element={only('customer', <MyParcels key="r" as="receiver" />)} />
          <Route path="/transport" element={only('transporter', <Vehicles />)} />
          <Route path="/transport/parcels" element={only('transporter', <Parcels />)} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
