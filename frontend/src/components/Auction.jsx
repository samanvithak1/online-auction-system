import React, { useState, useEffect, useCallback } from 'react';
import { auctionAPI } from '../services/api';
import BidForm from './BidForm';
import { Clock, ShieldCheck, Trophy, Sparkles, RefreshCw } from 'lucide-react';

export default function Auction({ user }) {
  const [auction, setAuction] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [timeLeft, setTimeLeft] = useState('');

  // Default seed auction ID or fetch first available
  const auctionId = 'default';

  const fetchAuction = useCallback(async (isInitial = false) => {
    try {
      // In production/demo, if auctionId is 'default', fetch current active auction
      const response = await auctionAPI.getAuction(auctionId);
      setAuction(response.data);
      setError(null);
    } catch (err) {
      if (isInitial) {
        setError(err.message);
      }
    } finally {
      if (isInitial) {
        setLoading(false);
      }
    }
  }, [auctionId]);

  // Polling every 2 seconds for live updates
  useEffect(() => {
    fetchAuction(true);
    const pollInterval = setInterval(() => {
      fetchAuction(false);
    }, 2000);

    return () => clearInterval(pollInterval);
  }, [fetchAuction]);

  // Countdown timer logic
  useEffect(() => {
    if (!auction || !auction.end_time) return;

    const timer = setInterval(() => {
      const now = new Date().getTime();
      const end = new Date(auction.end_time).getTime();
      const distance = end - now;

      if (distance <= 0) {
        setTimeLeft('AUCTION CLOSED');
        clearInterval(timer);
      } else {
        const hours = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((distance % (1000 * 60)) / 1000);
        setTimeLeft(`${hours.toString().padStart(2, '0')}h : ${minutes.toString().padStart(2, '0')}m : ${seconds.toString().padStart(2, '0')}s`);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [auction]);

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '4rem' }}>
        <RefreshCw size={32} className="spin-icon" style={{ animation: 'spin 1s linear infinite', color: 'var(--primary)' }} />
        <p style={{ marginTop: '1rem', color: 'var(--text-muted)' }}>Loading live auction room...</p>
      </div>
    );
  }

  if (error || !auction) {
    return (
      <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center' }}>
        <h3 style={{ color: 'var(--accent-rose)', marginBottom: '1rem' }}>Unable to load auction</h3>
        <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>{error || 'No active auction available.'}</p>
        <button className="btn-primary" style={{ maxWidth: '200px', margin: '0 auto' }} onClick={() => fetchAuction(true)}>
          Retry Connection
        </button>
      </div>
    );
  }

  const isEnded = auction.status === 'ENDED' || timeLeft === 'AUCTION CLOSED';

  return (
    <div className="auction-grid">
      {/* Left Column: Auction Item Details */}
      <div className="glass-panel auction-main">
        <div className="item-badge-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Sparkles size={18} style={{ color: 'var(--accent-gold)' }} />
            <span style={{ fontSize: '0.85rem', color: 'var(--accent-gold)', fontWeight: 700, letterSpacing: '0.05em' }}>
              FEATURED ITEM
            </span>
          </div>

          <span className={`status-badge ${isEnded ? 'status-ended' : 'status-active'}`}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: isEnded ? 'var(--accent-rose)' : 'var(--accent-emerald)' }} />
            {isEnded ? 'ENDED' : 'LIVE AUCTION'}
          </span>
        </div>

        <h1 className="item-title">{auction.item_name}</h1>
        <p className="item-description">{auction.description}</p>

        {/* Current Highest Bid Card */}
        <div className="bidding-status-card">
          <div className="stat-box">
            <span className="stat-label">Current Highest Bid</span>
            <span className="stat-value-amount">
              ₹{parseFloat(auction.highest_bid || 0).toLocaleString('en-IN')}
            </span>
          </div>

          <div className="stat-box">
            <span className="stat-label">Highest Bidder</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Trophy size={20} style={{ color: 'var(--accent-gold)' }} />
              <span className="stat-value-bidder">
                {auction.highest_bidder_name || 'No bids yet'}
              </span>
            </div>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
              Starting Price: ₹{parseFloat(auction.starting_price).toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        {/* Countdown Box */}
        <div className="countdown-box">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <Clock size={24} style={{ color: '#a5b4fc' }} />
            <div>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                Time Remaining
              </span>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                Official Server Timer
              </div>
            </div>
          </div>
          <div className="countdown-timer">{timeLeft}</div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1.5rem', color: 'var(--text-dim)', fontSize: '0.85rem' }}>
          <ShieldCheck size={16} style={{ color: 'var(--accent-emerald)' }} />
          <span>PostgreSQL Transaction Protected • Guaranteed Single-Winner Lock</span>
        </div>
      </div>

      {/* Right Column: Bid Form Sidebar */}
      <BidForm auction={auction} user={user} onBidSuccess={() => fetchAuction(false)} />
    </div>
  );
}
