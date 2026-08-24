import React, { useState } from 'react';
import { auctionAPI } from '../services/api';
import { Send, CheckCircle2, AlertTriangle } from 'lucide-react';

export default function BidForm({ auction, user, onBidSuccess }) {
  const currentHighest = parseFloat(auction.highest_bid || 0);
  const minRequiredBid = currentHighest + 1;

  const [amount, setAmount] = useState(currentHighest + 50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const handleQuickAdd = (increment) => {
    setAmount((prev) => Math.max(minRequiredBid, (parseFloat(prev) || currentHighest) + increment));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const numericBid = parseFloat(amount);
    if (isNaN(numericBid) || numericBid <= currentHighest) {
      setError(`Bid must be strictly greater than current highest bid of ₹${currentHighest}`);
      return;
    }

    setLoading(true);

    try {
      const response = await auctionAPI.placeBid(auction.id, numericBid);
      setSuccessMsg(response.data.message || `Bid of ₹${numericBid} placed successfully!`);
      if (onBidSuccess) {
        onBidSuccess();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const isEnded = auction.status === 'ENDED';

  return (
    <div className="glass-panel bid-sidebar">
      <div>
        <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.4rem', fontWeight: 700, marginBottom: '0.5rem' }}>
          Place Your Bid
        </h3>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
          Enter an amount strictly higher than ₹{currentHighest.toLocaleString('en-IN')}.
        </p>

        {successMsg && (
          <div className="alert-box alert-success">
            <CheckCircle2 size={18} />
            <span>{successMsg}</span>
          </div>
        )}

        {error && (
          <div className="alert-box alert-error">
            <AlertTriangle size={18} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Bid Amount (₹)</label>
            <div style={{ relative: 'relative' }}>
              <input
                type="number"
                step="0.01"
                min={minRequiredBid}
                className="form-input"
                style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--accent-gold)' }}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                disabled={isEnded || loading}
                required
              />
            </div>
          </div>

          <div style={{ marginBottom: '0.5rem' }}>
            <span className="stat-label">Quick Add</span>
            <div className="bid-quick-buttons">
              <button
                type="button"
                className="btn-quick"
                onClick={() => handleQuickAdd(50)}
                disabled={isEnded || loading}
              >
                +₹50
              </button>
              <button
                type="button"
                className="btn-quick"
                onClick={() => handleQuickAdd(100)}
                disabled={isEnded || loading}
              >
                +₹100
              </button>
              <button
                type="button"
                className="btn-quick"
                onClick={() => handleQuickAdd(500)}
                disabled={isEnded || loading}
              >
                +₹500
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn-primary"
            disabled={isEnded || loading || !user}
            style={{ marginTop: '1rem' }}
          >
            {loading ? (
              'Submitting Bid...'
            ) : isEnded ? (
              'Auction Ended'
            ) : !user ? (
              'Log In to Place Bid'
            ) : (
              <>
                <Send size={18} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} />
                Submit Bid of ₹{parseFloat(amount || 0).toLocaleString('en-IN')}
              </>
            )}
          </button>
        </form>
      </div>

      <div style={{ borderTop: '1px solid var(--bg-card-border)', paddingTop: '1rem', marginTop: '1.5rem' }}>
        <p style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textAlign: 'center', lineHeight: 1.4 }}>
          ⚡ Bids are protected by PostgreSQL row-level locks. Exactly one bid is accepted per millisecond interval.
        </p>
      </div>
    </div>
  );
}
