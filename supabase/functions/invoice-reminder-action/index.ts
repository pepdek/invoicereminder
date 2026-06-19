import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

function htmlPage(title: string, message: string, detail = ''): Response {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title} — Invoice Reminder by LawStack</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Inter', sans-serif; background: #F7F7F6; color: #0A0A09;
           display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 24px; }
    .card { background: white; border: 1px solid #E8E8E6; border-radius: 6px;
            padding: 40px; max-width: 480px; width: 100%; }
    h1 { font-size: 22px; font-weight: 600; margin-bottom: 12px; }
    p  { font-size: 15px; color: #6B6B69; line-height: 1.6; }
    pre { font-family: 'Courier New', monospace; font-size: 12px; background: #F7F7F6;
          border: 1px solid #E8E8E6; border-radius: 6px; padding: 16px; margin-top: 20px;
          white-space: pre-wrap; word-break: break-word; color: #0A0A09; }
    .brand { font-size: 12px; color: #A8A8A5; margin-top: 32px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message}</p>
    ${detail ? `<pre>${detail}</pre>` : ''}
    <p class="brand">Invoice Reminder by LawStack</p>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

Deno.serve(async (req: Request) => {
  const url    = new URL(req.url);
  const token  = url.searchParams.get('token');
  const action = url.searchParams.get('action') as 'pause' | 'resume' | 'view' | null;

  if (!token || !action || !['pause', 'resume', 'view'].includes(action)) {
    return htmlPage('Invalid link', 'This link is missing required parameters. Check your weekly summary email for a valid link.');
  }

  // Look up token
  const { data: tokenRow, error: tokenErr } = await supabase
    .from('invoice_reminder_action_tokens')
    .select('id,firm_id,sequence_id,action,used_at,expires_at')
    .eq('token', token)
    .eq('action', action)
    .maybeSingle();

  if (tokenErr || !tokenRow) {
    return htmlPage('Invalid link', 'This link is not valid. It may have been removed or never existed.');
  }

  const row = tokenRow as {
    id: string;
    firm_id: string;
    sequence_id: string;
    action: string;
    used_at: string | null;
    expires_at: string;
  };

  // Check expiry
  if (new Date(row.expires_at) < new Date()) {
    return htmlPage('Link expired', 'This link expired 14 days after it was sent. Request a fresh link from your next Monday summary.');
  }

  // Check already used (for pause/resume — allow repeated view)
  if (row.used_at && action !== 'view') {
    return htmlPage('Already done', 'This action has already been applied. Check your next Monday summary for current status.');
  }

  // Execute action
  if (action === 'pause') {
    await supabase
      .from('invoice_reminder_sequences')
      .update({ status: 'paused', stopped_reason: 'attorney_paused' })
      .eq('id', row.sequence_id)
      .eq('status', 'active');

    await supabase
      .from('invoice_reminder_action_tokens')
      .update({ used_at: new Date().toISOString() })
      .eq('id', row.id);

    return htmlPage(
      'Sequence paused.',
      'No more reminders will be sent for this invoice until you resume the sequence. You will see this in your next Monday summary.'
    );
  }

  if (action === 'resume') {
    await supabase
      .from('invoice_reminder_sequences')
      .update({ status: 'active', stopped_reason: null })
      .eq('id', row.sequence_id)
      .eq('status', 'paused');

    await supabase
      .from('invoice_reminder_action_tokens')
      .update({ used_at: new Date().toISOString() })
      .eq('id', row.id);

    return htmlPage(
      'Sequence resumed.',
      'Reminders for this invoice are active again. The next scan will pick it up at 6am.'
    );
  }

  if (action === 'view') {
    // Get the most recent send for this sequence
    const { data: sendRow } = await supabase
      .from('invoice_reminder_sends')
      .select('touch_number,sent_at,recipient_email,status')
      .eq('sequence_id', row.sequence_id)
      .order('touch_number', { ascending: false })
      .limit(1)
      .maybeSingle();

    // Get sequence info
    const { data: seqRow } = await supabase
      .from('invoice_reminder_sequences')
      .select('client_display_name,invoice_amount,touch_count')
      .eq('id', row.sequence_id)
      .maybeSingle();

    // Get template body
    const { data: tmplRow } = await supabase
      .from('invoice_reminder_templates')
      .select('touch1_body,touch2_body,touch3_body')
      .eq('firm_id', row.firm_id)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle();

    const send = sendRow as { touch_number: number; sent_at: string; recipient_email: string; status: string } | null;
    const seq  = seqRow  as { client_display_name: string; invoice_amount: number; touch_count: number } | null;
    const tmpl = tmplRow as { touch1_body: string; touch2_body: string; touch3_body: string } | null;

    if (!send || !seq || !tmpl) {
      return htmlPage('No email found', 'No reminder has been sent for this invoice yet.');
    }

    const bodyKey = `touch${send.touch_number}_body` as keyof typeof tmpl;
    const detail  = tmpl[bodyKey] ?? '(template not found)';

    const sentDate = new Date(send.sent_at).toLocaleDateString('en-US', {
      month: 'long', day: 'numeric', year: 'numeric',
    });

    return htmlPage(
      `Touch ${send.touch_number} — sent ${sentDate}`,
      `Sent to: ${send.recipient_email} · Status: ${send.status}`,
      detail
    );
  }

  return htmlPage('Unknown action', 'Unrecognized action. Check your weekly summary for valid links.');
});
