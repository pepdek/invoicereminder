import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Logo from '@/components/Logo';
import { buildClioAuthUrl } from '@/lib/clio';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

type VerifyState = 'checking' | 'valid' | 'invalid';

export default function Connect() {
  const [searchParams]    = useSearchParams();
  const navigate          = useNavigate();
  const sessionId         = searchParams.get('session_id') ?? '';
  const [verifyState, setVerifyState] = useState<VerifyState>('checking');
  const [oauthLoading, setOauthLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!sessionId) { navigate('/', { replace: true }); return; }
    verify(sessionId);
  }, [sessionId, navigate]);

  async function verify(sid: string) {
    try {
      const res  = await fetch(`${SUPABASE_URL}/functions/v1/verify-stripe-session`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sid }),
      });
      const data = await res.json() as { valid?: boolean };
      setVerifyState(res.ok && data.valid ? 'valid' : 'invalid');
    } catch {
      setVerifyState('invalid');
    }
  }

  function handleClioConnect() {
    setOauthLoading(true);
    setError('');
    try {
      window.location.href = buildClioAuthUrl(sessionId);
    } catch {
      setError('Could not build Clio authorization URL. Check that VITE_INVOICE_REMINDER_CLIO_CLIENT_ID is set.');
      setOauthLoading(false);
    }
  }

  return (
    <div className="page-wrapper">
      <nav className="nav">
        <div className="nav-inner"><Logo /></div>
      </nav>

      <div className="container" style={{ paddingTop: 88, paddingBottom: 80 }}>

        {verifyState === 'checking' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'flex-start' }}>
            <span className="spinner-light" />
            <p style={{ color: 'var(--color-muted)', margin: 0 }}>Confirming payment…</p>
          </div>
        )}

        {verifyState === 'invalid' && (
          <div style={{ maxWidth: 440 }}>
            <h1 style={{ fontSize: 'clamp(1.5rem, 4vw, 2rem)', marginBottom: 12 }}>Payment not confirmed.</h1>
            <p style={{ marginBottom: 28 }}>
              We couldn't verify your Stripe payment. Please return to the checkout page and try again.
            </p>
            <button className="btn-secondary" onClick={() => navigate('/')}>Back to start</button>
          </div>
        )}

        {verifyState === 'valid' && (
          <div style={{ maxWidth: 480 }}>
            <p className="eyebrow" style={{ marginBottom: 20 }}>Step 1 of 2</p>

            <h1 style={{ marginBottom: 20 }}>
              Payment confirmed. Now connect Clio.
            </h1>

            <p style={{ fontSize: 16, marginBottom: 40 }}>
              Invoice Reminder needs read-only access to your invoices, contacts, and matters in Clio. We never write to Clio.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
              <button
                className="btn-primary"
                onClick={handleClioConnect}
                disabled={oauthLoading}
                style={{ fontSize: 16, padding: '15px 32px' }}
              >
                {oauthLoading
                  ? <><span className="spinner" />Connecting…</>
                  : 'Connect Clio'
                }
              </button>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--color-muted)' }}>
                Takes 90 seconds. Read-only access only.
              </p>
              {error && <p style={{ margin: 0, fontSize: 13, color: 'var(--color-error)' }}>{error}</p>}
            </div>

            <div style={{ borderTop: '1px solid var(--color-border)', margin: '40px 0 28px' }} />

            <p style={{ fontSize: 13, color: 'var(--color-muted)', marginBottom: 14 }}>
              We request only three Clio scopes:
            </p>
            {[
              'invoices — invoice status, amount, and due date',
              'contacts — client name and email',
              'matters — matter name and status',
            ].map((scope) => (
              <div key={scope} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 8 }}>
                <span style={{ color: 'var(--color-accent)', fontWeight: 600, fontSize: 14, lineHeight: 1.5, flexShrink: 0 }}>—</span>
                <span style={{ fontSize: 13, color: 'var(--color-body)' }}>{scope}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
