interface TemplatePreviewProps {
  attorneyName: string;
  firmName: string;
  firmPhone: string;
  touch3Escalation: boolean;
}

function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? `{${key}}`);
}

export default function TemplatePreview({
  attorneyName,
  firmName,
  firmPhone,
  touch3Escalation,
}: TemplatePreviewProps) {
  const vars = {
    client_first_name:     'Sarah',
    invoice_number:        '1042',
    matter_name:           'Estate of Williams',
    invoice_amount:        '$3,250.00',
    due_date:              'May 15, 2026',
    attorney_display_name: attorneyName || 'Your Name',
    firm_name:             firmName     || 'Your Firm Name',
    firm_phone:            firmPhone    || '(555) 000-0000',
  };

  const touch1Subject = renderTemplate('Invoice #{invoice_number} — {matter_name} — Payment Due', vars);
  const touch1Body    = renderTemplate(
    `{client_first_name},\n\nI'm following up on Invoice #{invoice_number} for {matter_name}, which was due on {due_date}.\n\nInvoice amount: {invoice_amount}\n\nIf you've already sent payment, please disregard this message.\n\nTo make a payment or discuss your balance, please reply to this email or contact our office at {firm_phone}.\n\nThank you,\n{attorney_display_name}\n{firm_name}`,
    vars
  );

  const touch2Subject = renderTemplate('Follow-up: Invoice #{invoice_number} — {matter_name}', vars);
  const touch2Body    = renderTemplate(
    `{client_first_name},\n\nI wanted to follow up on my previous message regarding Invoice #{invoice_number} for {matter_name}, which remains outstanding.\n\nBalance due: {invoice_amount}\n\nPlease reply or contact our office if you have any questions.\n\nThank you,\n{attorney_display_name}\n{firm_name}`,
    vars
  );

  const touch3Subject = renderTemplate('Final notice: Invoice #{invoice_number} — {matter_name}', vars);
  const touch3Body    = renderTemplate(
    `{client_first_name},\n\nThis is a final notice regarding Invoice #{invoice_number} for {matter_name}.\n\nBalance due: {invoice_amount}\nOriginal due date: {due_date}\n\n${touch3Escalation ? 'Please be advised that failure to remit payment may require us to pursue further remedies.\n\n' : ''}Please contact our office at your earliest convenience to arrange payment.\n\n{attorney_display_name}\n{firm_name}`,
    vars
  );

  const touches = [
    { label: 'Touch 1 — first reminder', subject: touch1Subject, body: touch1Body },
    { label: 'Touch 2 — follow-up',      subject: touch2Subject, body: touch2Body },
    { label: 'Touch 3 — final notice',   subject: touch3Subject, body: touch3Body },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {touches.map((t) => (
        <div key={t.label}>
          <p className="template-label">{t.label}</p>
          <p style={{ fontSize: 11, color: 'var(--color-muted)', marginBottom: 8, fontFamily: 'var(--font-mono)' }}>
            Subject: {t.subject}
          </p>
          <div className="template-card">{t.body}</div>
        </div>
      ))}

      <div className="info-box">
        These emails send from your address. Your name and firm appear as the sender. No LawStack branding is visible to the client.
      </div>
    </div>
  );
}
