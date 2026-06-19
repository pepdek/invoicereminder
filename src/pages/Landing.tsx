import { useState } from 'react';
import Logo from '@/components/Logo';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

export default function Landing() {
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');

  async function handleCTA() {
    setLoading(true);
    setError('');
    try {
      const res  = await fetch(`${SUPABASE_URL}/functions/v1/create-checkout-session`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ app: 'invoice_reminder' }),
      });
      const data = await res.json() as { url?: string; error?: string };
      if (!res.ok || !data.url) { setError(data.error ?? 'Something went wrong. Please try again.'); setLoading(false); return; }
      window.location.href = data.url;
    } catch {
      setError('Something went wrong. Please try again.');
      setLoading(false);
    }
  }

  return (
    <div className="page-wrapper">
      {/* Nav */}
      <nav className="nav">
        <div className="nav-inner">
          <Logo />
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--color-accent)' }}>$59/month</span>
        </div>
      </nav>

      {/* Hero */}
      <div className="container" style={{ paddingTop: 88, paddingBottom: 72 }}>
        <h1 style={{ marginBottom: 24 }}>
          Your invoices are sitting there. They won't collect themselves.
        </h1>

        <p style={{ fontSize: 18, marginBottom: 40, maxWidth: 560 }}>
          Invoice Reminder connects to Clio, watches every unpaid invoice, and sends a professional payment reminder on your behalf. You approve the template once. It runs automatically. Stops when they pay.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
          <button
            className="btn-primary"
            onClick={handleCTA}
            disabled={loading}
            style={{ fontSize: 16, padding: '15px 32px' }}
          >
            {loading
              ? <><span className="spinner" />Redirecting to checkout…</>
              : 'Connect Clio — $59/month'
            }
          </button>
          {error && <p style={{ margin: 0, fontSize: 13, color: 'var(--color-error)' }}>{error}</p>}
        </div>
      </div>

      <div style={{ borderTop: '1px solid var(--color-border)' }} />

      {/* How it works */}
      <div className="container" style={{ paddingTop: 64, paddingBottom: 64 }}>
        <p className="eyebrow" style={{ marginBottom: 32 }}>How it works</p>
        <ul className="step-list">
          {[
            { title: 'Connect Clio in 90 seconds.', body: 'Read-only access to your invoices, contacts, and matters. We never write to Clio.' },
            { title: 'Approve your template once.', body: 'Professional. On your letterhead. We present it. You confirm it. You own it.' },
            { title: 'It runs automatically.',      body: 'When an invoice hits your threshold, the reminder goes out. When they pay, it stops. You get a Monday summary.' },
          ].map((s, i) => (
            <li key={i} className="step-item">
              <span className="step-number">{i + 1}</span>
              <div>
                <p className="step-content-title">{s.title}</p>
                <p className="step-content-body">{s.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div style={{ borderTop: '1px solid var(--color-border)' }} />

      {/* Math block */}
      <div className="container" style={{ paddingTop: 64, paddingBottom: 64 }}>
        <div className="card">
          {[
            <>One <span className="mono" style={{ fontSize: '1em', color: 'var(--color-cta)' }}>$3,000</span> invoice that pays in <span className="mono" style={{ fontSize: '1em' }}>35 days</span> instead of <span className="mono" style={{ fontSize: '1em' }}>90 days</span>.</>,
            <><span className="mono" style={{ fontSize: '1em' }}>$59/month</span>.</>,
            <>Do the math.</>,
          ].map((line, i) => (
            <p key={i} style={{
              fontFamily: 'var(--font-serif)',
              fontSize: 'clamp(1.25rem, 3vw, 1.625rem)',
              color: 'var(--color-headline)',
              lineHeight: 1.3,
              letterSpacing: '-0.02em',
              marginBottom: i < 2 ? 8 : 0,
            }}>
              {line}
            </p>
          ))}
        </div>
      </div>

      <div style={{ borderTop: '1px solid var(--color-border)' }} />

      {/* Data scope */}
      <div className="container" style={{ paddingTop: 64, paddingBottom: 64 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 40 }}>
          <div>
            <p className="eyebrow" style={{ marginBottom: 16 }}>What it reads from Clio</p>
            <p style={{ fontSize: 15 }}>Invoice amount, due date, client name, matter name, payment status. Nothing else.</p>
          </div>
          <div>
            <p className="eyebrow" style={{ marginBottom: 16 }}>What it never reads</p>
            <p style={{ fontSize: 15 }}>Case facts. Communications. Confidential content. Trust balances. We read the billing layer, not the practice layer.</p>
          </div>
        </div>
      </div>

      <div style={{ borderTop: '1px solid var(--color-border)' }} />

      {/* Bottom CTA */}
      <div className="container" style={{ paddingTop: 64, paddingBottom: 96, textAlign: 'center' }}>
        <button
          className="btn-primary"
          onClick={handleCTA}
          disabled={loading}
          style={{ fontSize: 16, padding: '15px 32px' }}
        >
          {loading ? 'Redirecting…' : 'Connect Clio — $59/month'}
        </button>
        <p style={{ fontSize: 13, color: 'var(--color-muted)', marginTop: 12 }}>
          No trial. Day-one charge. Cancel any time.
        </p>
      </div>

      {/* Footer */}
      <footer className="footer">
        <div className="footer-inner">
          <span>Invoice Reminder by LawStack — invoicereminder.lawstack.co</span>
          <span style={{ display: 'flex', gap: 20 }}>
            <a href="https://lawstack.co/legal/terms" className="footer-link" target="_blank" rel="noopener noreferrer">Terms of Service</a>
            <a href="mailto:pep@lawstack.co" className="footer-link">pep@lawstack.co</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
