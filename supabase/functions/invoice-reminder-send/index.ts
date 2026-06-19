import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const CLIO_API_BASE = 'https://app.clio.com/api/v4';
const RESEND_API    = 'https://api.resend.com/emails';

interface SendPayload {
  firm_id: string;
  sequence_id: string;
  clio_invoice_id: string;
  touch_number: number;
  access_token: string;
  invoice: {
    number: string;
    due_at: string;
    balance: number;
    total: number;
    client: { id: number; name: string };
    matter: { id: number };
  };
}

interface Account {
  sender_display_name: string;
  sender_email: string;
  firm_name: string;
  firm_phone: string;
  cc_email: string | null;
  touch3_escalation: boolean;
  clio_user_id: string;
}

interface Template {
  touch1_subject: string;
  touch1_body: string;
  touch2_subject: string;
  touch2_body: string;
  touch3_subject: string;
  touch3_body: string;
}

function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? `{${key}}`);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
    });
  }

  let payload: SendPayload;
  try {
    payload = await req.json() as SendPayload;
  } catch {
    return new Response(JSON.stringify({ error: 'invalid payload' }), { status: 400 });
  }

  const { firm_id, sequence_id, clio_invoice_id, touch_number, access_token, invoice } = payload;
  const idempotencyKey = `${firm_id}:${clio_invoice_id}:${touch_number}`;

  // Idempotency check — unique constraint on idempotency_key handles races,
  // but check first to avoid unnecessary Clio/Resend API calls
  const { data: existing } = await supabase
    .from('invoice_reminder_sends')
    .select('id, status')
    .eq('idempotency_key', idempotencyKey)
    .maybeSingle();

  if (existing) {
    console.log(`Skipping duplicate send: ${idempotencyKey}`);
    return new Response(JSON.stringify({ ok: true, skipped: true }), { status: 200 });
  }

  // Fetch account settings
  const { data: accountRow, error: accountErr } = await supabase
    .from('invoice_reminder_accounts')
    .select('sender_display_name, sender_email, firm_name, firm_phone, cc_email, touch3_escalation, clio_user_id')
    .eq('firm_id', firm_id)
    .maybeSingle();

  if (accountErr || !accountRow) {
    console.error(`Account not found for firm=${firm_id}`);
    return new Response(JSON.stringify({ error: 'account not found' }), { status: 404 });
  }

  const account = accountRow as Account;

  // Fetch template
  const { data: tmplRow } = await supabase
    .from('invoice_reminder_templates')
    .select('touch1_subject,touch1_body,touch2_subject,touch2_body,touch3_subject,touch3_body')
    .eq('firm_id', firm_id)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();

  const template = tmplRow as Template | null;
  if (!template) {
    console.error(`No template for firm=${firm_id}`);
    return new Response(JSON.stringify({ error: 'template not found' }), { status: 404 });
  }

  // Get client email from Clio
  const contactRes = await fetch(
    `${CLIO_API_BASE}/contacts/${invoice.client.id}.json?fields=id,email_addresses`,
    { headers: { 'Authorization': `Bearer ${access_token}` } }
  );

  let recipientEmail = '';
  if (contactRes.ok) {
    const contact = await contactRes.json() as {
      data: { email_addresses?: { address: string; name: string }[] }
    };
    const primary = contact.data.email_addresses?.find(
      (e) => e.name === 'Work' || e.name === 'work'
    ) ?? contact.data.email_addresses?.[0];
    recipientEmail = primary?.address ?? '';
  }

  if (!recipientEmail) {
    const errMsg = `No email for client=${invoice.client.id} — cannot send touch ${touch_number}`;
    console.error(errMsg);

    await supabase.from('invoice_reminder_sends').insert({
      sequence_id,
      firm_id,
      touch_number,
      idempotency_key: idempotencyKey,
      status:          'failed',
      error_message:   errMsg,
    });

    return new Response(JSON.stringify({ error: errMsg }), { status: 422 });
  }

  // Render template variables
  const balanceCents  = Math.round((invoice.balance ?? invoice.total) * 100);
  const clientName    = invoice.client.name ?? '';
  const firstName     = clientName.split(' ')[0] ?? clientName;
  const dueDateStr    = invoice.due_at?.split('T')[0] ?? '';

  const vars: Record<string, string> = {
    client_first_name:     firstName,
    invoice_number:        invoice.number ?? '',
    matter_name:           '',    // fetched below if needed — use from sequence
    invoice_amount:        formatCurrency(balanceCents),
    due_date:              formatDate(dueDateStr),
    attorney_display_name: account.sender_display_name ?? '',
    firm_name:             account.firm_name ?? '',
    firm_phone:            account.firm_phone ?? '',
  };

  // Fetch matter name for template variables
  if (invoice.matter?.id) {
    const matterRes = await fetch(
      `${CLIO_API_BASE}/matters/${invoice.matter.id}.json?fields=id,display_number,description`,
      { headers: { 'Authorization': `Bearer ${access_token}` } }
    );
    if (matterRes.ok) {
      const matterData = await matterRes.json() as { data: { description?: string; display_number?: string } };
      vars.matter_name = matterData.data.description ?? matterData.data.display_number ?? '';
    }
  }

  // Select subject and body for this touch
  const subjectKey = `touch${touch_number}_subject` as keyof Template;
  const bodyKey    = `touch${touch_number}_body` as keyof Template;
  const subject    = renderTemplate(template[subjectKey] ?? '', vars);
  const body       = renderTemplate(template[bodyKey] ?? '', vars);

  // Send via Resend
  const resendKey = Deno.env.get('RESEND_API_KEY');
  if (!resendKey) {
    console.error('RESEND_API_KEY not set');
    return new Response(JSON.stringify({ error: 'email not configured' }), { status: 500 });
  }

  const emailPayload: Record<string, unknown> = {
    from:     `${account.sender_display_name} <${account.sender_email}>`,
    to:       [recipientEmail],
    reply_to: account.sender_email,
    subject,
    text:     body,
  };

  if (account.cc_email) {
    emailPayload.cc = [account.cc_email];
  }

  const sendRes = await fetch(RESEND_API, {
    method:  'POST',
    headers: {
      'Authorization': `Bearer ${resendKey}`,
      'Content-Type':  'application/json',
    },
    body: JSON.stringify(emailPayload),
  });

  const sendData = await sendRes.json() as { id?: string; statusCode?: number; message?: string };

  if (!sendRes.ok) {
    const errMsg = sendData.message ?? 'Resend API error';
    console.error(`Send failed firm=${firm_id} invoice=${clio_invoice_id} touch=${touch_number}:`, errMsg);

    await supabase.from('invoice_reminder_sends').insert({
      sequence_id,
      firm_id,
      touch_number,
      idempotency_key: idempotencyKey,
      sent_at:         null,
      status:          'failed',
      error_message:   errMsg,
      recipient_email: recipientEmail,
    });

    return new Response(JSON.stringify({ error: errMsg }), { status: 500 });
  }

  const resendMessageId = sendData.id ?? '';
  const now = new Date().toISOString();

  // Log successful send
  await supabase.from('invoice_reminder_sends').insert({
    sequence_id,
    firm_id,
    touch_number,
    idempotency_key: idempotencyKey,
    sent_at:         now,
    resend_message_id: resendMessageId,
    recipient_email: recipientEmail,
    status:          'sent',
  });

  // Update sequence touch_count and next_touch_at
  const { data: seqRow } = await supabase
    .from('invoice_reminder_sequences')
    .select('touch_count, invoice_due_date')
    .eq('id', sequence_id)
    .maybeSingle();

  const { data: acctRow } = await supabase
    .from('invoice_reminder_accounts')
    .select('threshold_days, sequence_depth')
    .eq('firm_id', firm_id)
    .maybeSingle();

  if (seqRow && acctRow) {
    const seq = seqRow as { touch_count: number; invoice_due_date: string };
    const acct = acctRow as { threshold_days: number; sequence_depth: number };
    const newTouchCount = seq.touch_count + 1;
    const nextTouchNum  = newTouchCount + 1;
    const nextAt        = nextTouchNum <= acct.sequence_depth
      ? new Date(
          new Date(seq.invoice_due_date).getTime() +
          (acct.threshold_days + (nextTouchNum - 1) * 15) * 24 * 60 * 60 * 1000
        ).toISOString()
      : null;

    await supabase
      .from('invoice_reminder_sequences')
      .update({
        touch_count:   newTouchCount,
        last_touch_at: now,
        next_touch_at: nextAt,
        ...(newTouchCount >= acct.sequence_depth
          ? { status: 'completed', stopped_reason: 'sequence_complete' }
          : {}),
      })
      .eq('id', sequence_id);
  }

  console.log(`Sent touch=${touch_number} firm=${firm_id} invoice=${clio_invoice_id} to=${recipientEmail} resend=${resendMessageId}`);

  return new Response(JSON.stringify({ ok: true, resend_message_id: resendMessageId }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
