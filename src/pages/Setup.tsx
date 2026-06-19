import { useEffect, useState, type FormEvent, type ChangeEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Logo from '@/components/Logo';
import TemplatePreview from '@/components/TemplatePreview';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

const BLOCKED_EMAIL_DOMAINS = ['lawstack.co', 'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com'];

interface AccountData {
  firm_id: string;
  sender_display_name: string;
  sender_email: string;
  cc_email: string;
  firm_name: string;
  firm_phone: string;
  threshold_days: number;
  sequence_depth: number;
  touch3_escalation: boolean;
  minimum_invoice_amount: number;
}

interface FormState {
  threshold_days: number;
  sequence_depth: number;
  touch3_escalation: boolean;
  minimum_invoice_amount: number;
  sender_display_name: string;
  sender_email: string;
  firm_phone: string;
  cc_email: string;
  template_approved: boolean;
}

interface FormErrors { [key: string]: string | undefined }

type LoadState = 'loading' | 'ready' | 'error';

function validateSenderEmail(email: string): string | undefined {
  if (!email) return 'Sender email is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Please enter a valid email address.';
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  if (BLOCKED_EMAIL_DOMAINS.some((d) => domain === d)) return 'Please use your firm email address — not a personal email.';
  return undefined;
}

export default function Setup() {
  const [searchParams] = useSearchParams();
  const navigate       = useNavigate();
  const firmId         = searchParams.get('firm_id') ?? '';

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [form, setForm] = useState<FormState>({
    threshold_days: 30, sequence_depth: 3, touch3_escalation: false,
    minimum_invoice_amount: 0, sender_display_name: '', sender_email: '',
    firm_phone: '', cc_email: '', template_approved: false,
  });
  const [firmName, setFirmName]     = useState('');
  const [errors, setErrors]         = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    if (!firmId) { navigate('/', { replace: true }); return; }
    loadAccount(firmId);
  }, [firmId, navigate]);

  async function loadAccount(fid: string) {
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/invoice-reminder-get-setup?firm_id=${encodeURIComponent(fid)}`);
      if (!res.ok) { navigate('/', { replace: true }); return; }
      const data = await res.json() as AccountData;
      setFirmName(data.firm_name ?? '');
      setForm({
        threshold_days:         data.threshold_days         ?? 30,
        sequence_depth:         data.sequence_depth         ?? 3,
        touch3_escalation:      data.touch3_escalation      ?? false,
        minimum_invoice_amount: data.minimum_invoice_amount ?? 0,
        sender_display_name:    data.sender_display_name    ?? '',
        sender_email:           data.sender_email           ?? '',
        firm_phone:             data.firm_phone             ?? '',
        cc_email:               data.cc_email               ?? '',
        template_approved:      false,
      });
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function handleInput(e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const { name, value, type } = e.target;
    if (type === 'checkbox') {
      setField(name as keyof FormState, (e.target as HTMLInputElement).checked as FormState[keyof FormState]);
    } else if (['threshold_days','sequence_depth','minimum_invoice_amount'].includes(name)) {
      setField(name as keyof FormState, Number(value) as FormState[keyof FormState]);
    } else {
      setField(name as keyof FormState, value as FormState[keyof FormState]);
    }
  }

  function validate(): boolean {
    const errs: FormErrors = {};
    if (!form.sender_display_name.trim()) errs.sender_display_name = 'Sender name is required.';
    const emailErr = validateSenderEmail(form.sender_email);
    if (emailErr) errs.sender_email = emailErr;
    if (!form.template_approved) errs.template_approved = 'You must review and approve the templates before activating.';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/invoice-reminder-save-setup`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firm_id: firmId, ...form }),
      });
      if (!res.ok) {
        const data = await res.json() as { error?: string };
        setSubmitError(data.error ?? 'Something went wrong. Please try again.');
        setSubmitting(false);
        return;
      }
      navigate(`/confirmed?firm_id=${encodeURIComponent(firmId)}`);
    } catch {
      setSubmitError('Something went wrong. Please try again.');
      setSubmitting(false);
    }
  }

  if (loadState === 'loading') {
    return (
      <div className="page-wrapper">
        <nav className="nav"><div className="nav-inner"><Logo /></div></nav>
        <div className="container" style={{ paddingTop: 88 }}>
          <span className="spinner-light" />
        </div>
      </div>
    );
  }

  if (loadState === 'error') {
    return (
      <div className="page-wrapper">
        <nav className="nav"><div className="nav-inner"><Logo /></div></nav>
        <div className="container" style={{ paddingTop: 88 }}>
          <p style={{ color: 'var(--color-error)' }}>Could not load account. Please contact pep@lawstack.co.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-wrapper">
      <nav className="nav"><div className="nav-inner"><Logo /></div></nav>

      <div className="container" style={{ paddingTop: 64, paddingBottom: 96 }}>
        <p className="eyebrow" style={{ marginBottom: 20 }}>Step 2 of 2</p>

        <h1 style={{ fontSize: 'clamp(1.75rem, 4vw, 2.25rem)', marginBottom: 10 }}>
          Set up Invoice Reminder
        </h1>
        <p style={{ fontSize: 15, marginBottom: 56, maxWidth: 480 }}>
          These settings are set once. You won't need to return to this page.
        </p>

        <form onSubmit={handleSubmit} noValidate>

          {/* ── Reminder settings ── */}
          <p className="divider-label">Reminder settings</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 24, marginBottom: 48 }}>

            <div className="form-group">
              <label className="form-label" htmlFor="threshold_days">Days past due before first reminder</label>
              <div className="form-select-wrapper">
                <select className="form-select" id="threshold_days" name="threshold_days"
                  value={form.threshold_days} onChange={handleInput}>
                  <option value={15}>15 days</option>
                  <option value={30}>30 days (recommended)</option>
                  <option value={45}>45 days</option>
                  <option value={60}>60 days</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="sequence_depth">Number of reminder touches</label>
              <div className="form-select-wrapper">
                <select className="form-select" id="sequence_depth" name="sequence_depth"
                  value={form.sequence_depth} onChange={handleInput}>
                  <option value={1}>1 touch</option>
                  <option value={2}>2 touches</option>
                  <option value={3}>3 touches (recommended)</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label className="toggle-wrapper" htmlFor="touch3_escalation">
                <div className="toggle">
                  <input type="checkbox" name="touch3_escalation" id="touch3_escalation"
                    checked={form.touch3_escalation} onChange={handleInput} />
                  <div className="toggle-track" />
                  <div className="toggle-thumb" />
                </div>
                <div>
                  <span className="form-label" style={{ display: 'block', cursor: 'pointer' }}>Touch 3 escalation note</span>
                  <span className="form-hint" style={{ display: 'block', marginTop: 3 }}>
                    Adds a note that further action may be required. Off by default.
                  </span>
                </div>
              </label>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="minimum_invoice_amount">Skip invoices under this amount</label>
              <div style={{ position: 'relative' }}>
                <span style={{
                  position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)',
                  color: 'var(--color-muted)', fontSize: 14, pointerEvents: 'none', fontFamily: 'var(--font-mono)',
                }}>$</span>
                <input className="form-input" style={{ paddingLeft: 24 }}
                  type="number" id="minimum_invoice_amount" name="minimum_invoice_amount"
                  min={0} value={form.minimum_invoice_amount} onChange={handleInput} />
              </div>
              <span className="form-hint">Set to 0 to remind on all invoices.</span>
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--color-border)', margin: '0 0 40px' }} />

          {/* ── Sender identity ── */}
          <p className="divider-label">Sender identity</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 24, marginBottom: 48 }}>

            <div className="form-group">
              <label className="form-label" htmlFor="sender_display_name">Sender display name</label>
              <input className={`form-input${errors.sender_display_name ? ' error' : ''}`}
                type="text" id="sender_display_name" name="sender_display_name"
                value={form.sender_display_name} onChange={handleInput} placeholder="e.g. Jane Smith" />
              {errors.sender_display_name && <span className="form-error">{errors.sender_display_name}</span>}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="sender_email">
                Sender email address <span style={{ color: 'var(--color-error)' }}>*</span>
              </label>
              <input className={`form-input${errors.sender_email ? ' error' : ''}`}
                type="email" id="sender_email" name="sender_email"
                value={form.sender_email} onChange={handleInput} placeholder="jane@yourfirm.com" />
              {errors.sender_email
                ? <span className="form-error">{errors.sender_email}</span>
                : <span className="form-hint">Must be your firm email address. Client replies go here.</span>
              }
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="firm_phone">Firm phone number</label>
              <input className="form-input" type="tel" id="firm_phone" name="firm_phone"
                value={form.firm_phone} onChange={handleInput} placeholder="(555) 000-0000" />
              <span className="form-hint">Appears in the reminder body. Optional.</span>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="cc_email">CC on all sends</label>
              <input className="form-input" type="email" id="cc_email" name="cc_email"
                value={form.cc_email} onChange={handleInput} placeholder="Optional — e.g. your own email" />
              <span className="form-hint">If set, you'll receive a copy of every reminder sent.</span>
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--color-border)', margin: '0 0 40px' }} />

          {/* ── Template approval ── */}
          <p className="divider-label">Template approval</p>
          <p style={{ fontSize: 14, marginBottom: 28 }}>
            Review all three emails below. These send to your clients on your behalf. Your name appears as the sender — no LawStack branding is visible.
          </p>

          <TemplatePreview
            attorneyName={form.sender_display_name}
            firmName={firmName}
            firmPhone={form.firm_phone}
            touch3Escalation={form.touch3_escalation}
          />

          <div style={{ marginTop: 28, marginBottom: 40 }}>
            <label
              className="approval-checkbox"
              style={{ borderColor: errors.template_approved ? 'var(--color-error)' : undefined }}
            >
              <input type="checkbox" name="template_approved"
                checked={form.template_approved} onChange={handleInput} />
              <span className="approval-checkbox-label">
                I have reviewed all three templates. I confirm these emails will be sent on my behalf to my clients. I take responsibility for these communications.
              </span>
            </label>
            {errors.template_approved && (
              <p className="form-error" style={{ marginTop: 8 }}>{errors.template_approved}</p>
            )}
          </div>

          {submitError && <div className="error-box" style={{ marginBottom: 20 }}>{submitError}</div>}

          <button type="submit" className="btn-primary" disabled={submitting}
            style={{ fontSize: 16, padding: '15px 32px' }}>
            {submitting
              ? <><span className="spinner" />Activating…</>
              : 'Activate Invoice Reminder'
            }
          </button>
        </form>
      </div>
    </div>
  );
}
