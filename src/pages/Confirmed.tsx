import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Logo from '@/components/Logo';

export default function Confirmed() {
  const [searchParams] = useSearchParams();
  const navigate       = useNavigate();
  const firmId         = searchParams.get('firm_id') ?? '';

  useEffect(() => {
    if (!firmId) navigate('/', { replace: true });
  }, [firmId, navigate]);

  return (
    <div className="page-wrapper">
      <nav className="nav"><div className="nav-inner"><Logo /></div></nav>

      <div className="container" style={{ paddingTop: 80, paddingBottom: 96 }}>
        {/* Checkmark */}
        <div style={{
          width: 40, height: 40,
          borderRadius: 8,
          background: 'rgba(20, 184, 166, 0.12)',
          border: '1px solid rgba(20, 184, 166, 0.25)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          marginBottom: 28,
        }}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M3.5 9L7.5 13L14.5 5.5" stroke="#14B8A6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>

        <h1 style={{ marginBottom: 20 }}>Invoice Reminder is running.</h1>

        <p style={{ fontSize: 17, marginBottom: 56, maxWidth: 480 }}>
          Your first scan runs within the hour. When an invoice crosses your threshold, a reminder goes out on your behalf. You'll get your first Monday summary this week.
        </p>

        <div style={{ borderTop: '1px solid var(--color-border)', marginBottom: 40 }} />

        <p className="eyebrow" style={{ marginBottom: 32 }}>What happens next</p>

        <ul className="step-list" style={{ marginBottom: 56 }}>
          {[
            {
              title: 'We scan your Clio invoices every morning at 6am.',
              body:  'Outstanding and overdue invoices are checked daily. Nothing slips through.',
            },
            {
              title: 'When an invoice hits your threshold, Touch 1 goes out automatically.',
              body:  'Professional email, from your address, on your behalf. Stops the moment they pay.',
            },
            {
              title: 'Every Monday at 7am, you get a summary of every active sequence and every payment received.',
              body:  "That's your only required touchpoint. It takes 90 seconds to read.",
            },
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

        <div className="card" style={{ maxWidth: 480, padding: '20px 24px' }}>
          <p style={{ fontSize: 13, color: 'var(--color-body)', margin: 0, lineHeight: 1.6 }}>
            You can pause any sequence or view any sent email from the link in your weekly summary. No login required.
          </p>
        </div>

        <p style={{ fontSize: 13, color: 'var(--color-muted)', marginTop: 40 }}>
          Questions? Email{' '}
          <a href="mailto:pep@lawstack.co" style={{ color: 'var(--color-accent)' }}>pep@lawstack.co</a>
        </p>
      </div>

      <footer className="footer">
        <div className="footer-inner">
          <span>Invoice Reminder by LawStack</span>
          <a href="https://lawstack.co/legal/terms" className="footer-link" target="_blank" rel="noopener noreferrer">Terms of Service</a>
        </div>
      </footer>
    </div>
  );
}
