import React, { useState, useEffect } from 'react';
import Header from './components/Header';
import Auction from './components/Auction';
import Login from './components/Login';
import Register from './components/Register';

export default function App() {
  const [user, setUser] = useState(null);
  const [authView, setAuthView] = useState('login'); // 'login' | 'register'
  const [showAuthModal, setShowAuthModal] = useState(false);

  useEffect(() => {
    // Restore session from localStorage if present
    const storedUser = localStorage.getItem('auction_user');
    const storedToken = localStorage.getItem('auction_token');
    if (storedUser && storedToken) {
      try {
        setUser(JSON.parse(storedUser));
      } catch (err) {
        localStorage.removeItem('auction_user');
        localStorage.removeItem('auction_token');
      }
    }
  }, []);

  const handleLoginSuccess = (userData, token) => {
    setUser(userData);
    localStorage.setItem('auction_user', JSON.stringify(userData));
    localStorage.setItem('auction_token', token);
    setShowAuthModal(false);
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('auction_user');
    localStorage.removeItem('auction_token');
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header user={user} onLogout={handleLogout} />

      <main className="main-container">
        {!user ? (
          <div style={{ marginBottom: '2rem' }}>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem', marginBottom: '2rem' }}>
              <button
                className={`btn-outline ${authView === 'login' ? 'btn-primary' : ''}`}
                style={authView === 'login' ? { background: 'var(--primary)', color: '#fff' } : {}}
                onClick={() => setAuthView('login')}
              >
                Log In
              </button>
              <button
                className={`btn-outline ${authView === 'register' ? 'btn-primary' : ''}`}
                style={authView === 'register' ? { background: 'var(--primary)', color: '#fff' } : {}}
                onClick={() => setAuthView('register')}
              >
                Register
              </button>
            </div>

            {authView === 'login' ? (
              <Login
                onLoginSuccess={handleLoginSuccess}
                switchToRegister={() => setAuthView('register')}
              />
            ) : (
              <Register
                onRegisterSuccess={handleLoginSuccess}
                switchToLogin={() => setAuthView('login')}
              />
            )}
          </div>
        ) : null}

        <Auction user={user} />
      </main>
    </div>
  );
}
