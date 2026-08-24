import React from 'react';
import { Gavel, LogOut, User } from 'lucide-react';

export default function Header({ user, onLogout }) {
  return (
    <header className="app-header">
      <div className="logo-container">
        <div className="logo-icon">
          <Gavel size={22} />
        </div>
        <span className="logo-text">AUCTION ENGINE</span>
      </div>

      <div className="header-user">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginRight: '0.5rem' }}>
          <div className="pulse-dot" />
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>LIVE POLLING</span>
        </div>

        {user ? (
          <>
            <div className="user-badge">
              <User size={16} />
              <span>{user.name}</span>
            </div>
            <button className="btn-outline" onClick={onLogout} title="Logout">
              <LogOut size={16} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '4px' }} />
              Logout
            </button>
          </>
        ) : (
          <span style={{ fontSize: '0.85rem', color: 'var(--text-dim)' }}>Guest Mode</span>
        )}
      </div>
    </header>
  );
}
