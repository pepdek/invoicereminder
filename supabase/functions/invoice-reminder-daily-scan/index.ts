import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CLIO_API_BASE  = 'https://app.clio.com/api/v4';
const CLIO_TOKEN_URL = 'https://app.clio.com/oauth/token';
const REDIRECT_URI   = 'https://kaitfbrbvsmggfxgeiub.supabase.co/functions/v1/clio-oauth-callback';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

interface Account {
  firm_id: string;
  clio_access_token: string;
  clio_refresh_token: string;
  clio_token_expires_at: string;
  threshold_days: number;
  sequence_depth: number;
  minimum_invoice_amount: number;
}

interface ClioInvoice {
  id: number;
  number: string;
  due_at: string;
  total: number;
  balance: number;
  status: string;
  client: { id: number; name: string };
  matter: { id: number; status: string };
}

async function refreshClioToken(account: Account): Promise<string> {
  const expiresAt = new Date(account.clio_token_expires_at).getTime();
  const oneHourFromNow = Date.now() + 60 * 60 * 1000;

  if (expiresAt > oneHourFromNow) {
    return account.clio_access_token;
  }

  console.log(`Refreshing Clio token for firm=${account.firm_id}`);

  const res = await fetch(CLIO_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id:     Deno.env.get('INVOICE_REMINDER_CLIO_CLIENT_ID')!,
      client_secret: Deno.env.get('INVOICE_REMINDER_CLIO_CLIENT_SECRET')!,
      grant_type:    'refresh_token',
      refresh_token: account.clio_refresh_token,
      redirect_uri:  REDIRECT_URI,
    }),
  });

  if (!res.ok) {
    throw new Error(`Token refresh failed for firm=${account.firm_id}: ${await res.text()}`);
  }

  const tokens = await res.json() as { access_token: string; refresh_token: string; expires_in: number };
  const tokenExpiresAt = new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000).toISOString();

  await supabase
    .from('invoice_reminder_accounts')
    .update({
      clio_access_token:     tokens.access_token,
      clio_refresh_token:    tokens.refresh_token,
      clio_token_expires_at: tokenExpiresAt,
    })
    .eq('firm_id', account.firm_id);

  return tokens.access_token;
}

function daysPastDue(dueDateStr: string): number {
  const due  = new Date(dueDateStr);
  const now  = new Date();
  due.setHours(0, 0, 0, 0);
  now.setHours(0, 0, 0, 0);
  return Math.floor((now.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
}

function nextTouchAt(dueDateStr: string, thresholdDays: number, touchNumber: number): Date {
  const due = new Date(dueDateStr);
  // Touch 1: due + threshold; Touch 2: due + threshold + 15; Touch 3: due + threshold + 30
  const daysOffset = thresholdDays + (touchNumber - 1) * 15;
  return new Date(due.getTime() + daysOffset * 24 * 60 * 60 * 1000);
}

async function processAccount(account: Account) {
  let accessToken: string;
  try {
    accessToken = await refreshClioToken(account);
  } catch (err) {
    console.error(`Token refresh error firm=${account.firm_id}:`, err);
    return;
  }

  // Fetch outstanding and overdue invoices from Clio
  let invoices: ClioInvoice[] = [];
  try {
    const fields = 'id,number,due_at,total,balance,status,client{id,name},matter{id,status}';
    const qs = new URLSearchParams({
      'status[]': ['outstanding', 'overdue'].join(','),
      fields,
      limit: '200',
    });
    // Clio uses status[] array params
    const invoiceRes = await fetch(
      `${CLIO_API_BASE}/bills.json?${qs}&status[]=outstanding&status[]=overdue`,
      { headers: { 'Authorization': `Bearer ${accessToken}` } }
    );
    if (!invoiceRes.ok) {
      console.error(`Bills fetch failed firm=${account.firm_id}:`, await invoiceRes.text());
      return;
    }
    const data = await invoiceRes.json() as { data: ClioInvoice[] };
    invoices = data.data ?? [];
  } catch (err) {
    console.error(`Bills fetch error firm=${account.firm_id}:`, err);
    return;
  }

  for (const invoice of invoices) {
    try {
      await processInvoice(account, invoice, accessToken);
    } catch (err) {
      console.error(`processInvoice error firm=${account.firm_id} invoice=${invoice.id}:`, err);
    }
  }
}

async function processInvoice(account: Account, invoice: ClioInvoice, accessToken: string) {
  const invoiceId  = String(invoice.id);
  const firmId     = account.firm_id;
  const dueDateStr = invoice.due_at?.split('T')[0] ?? '';

  // Stop condition: invoice paid
  if (invoice.status === 'paid') {
    await supabase
      .from('invoice_reminder_sequences')
      .update({ status: 'completed', stopped_reason: 'paid' })
      .eq('firm_id', firmId)
      .eq('clio_invoice_id', invoiceId)
      .in('status', ['active', 'paused']);
    return;
  }

  // Stop condition: invoice voided
  if (invoice.status === 'void') {
    await supabase
      .from('invoice_reminder_sequences')
      .update({ status: 'stopped', stopped_reason: 'voided' })
      .eq('firm_id', firmId)
      .eq('clio_invoice_id', invoiceId)
      .in('status', ['active', 'paused']);
    return;
  }

  // Stop condition: matter closed
  if (invoice.matter?.status === 'Closed' || invoice.matter?.status === 'closed') {
    await supabase
      .from('invoice_reminder_sequences')
      .update({ status: 'stopped', stopped_reason: 'matter_closed' })
      .eq('firm_id', firmId)
      .eq('clio_invoice_id', invoiceId)
      .in('status', ['active', 'paused']);
    return;
  }

  // Skip if below minimum amount (balance in cents = dollars * 100)
  const balanceCents = Math.round((invoice.balance ?? invoice.total) * 100);
  if (balanceCents < account.minimum_invoice_amount) return;

  // Skip if not past threshold
  const dpd = daysPastDue(dueDateStr);
  if (dpd < account.threshold_days) return;

  // Get or create sequence
  const { data: existing } = await supabase
    .from('invoice_reminder_sequences')
    .select('id, status, touch_count')
    .eq('firm_id', firmId)
    .eq('clio_invoice_id', invoiceId)
    .maybeSingle();

  const seq = existing as { id: string; status: string; touch_count: number } | null;

  // Skip already completed/stopped sequences
  if (seq && (seq.status === 'completed' || seq.status === 'stopped')) return;

  // Skip paused sequences
  if (seq && seq.status === 'paused') return;

  // Create sequence if none exists
  if (!seq) {
    const touch1At = nextTouchAt(dueDateStr, account.threshold_days, 1);
    await supabase
      .from('invoice_reminder_sequences')
      .insert({
        firm_id:              firmId,
        clio_invoice_id:      invoiceId,
        clio_matter_id:       String(invoice.matter?.id ?? ''),
        client_display_name:  invoice.client?.name ?? '',
        invoice_amount:       balanceCents,
        invoice_due_date:     dueDateStr,
        status:               'active',
        touch_count:          0,
        next_touch_at:        touch1At.toISOString(),
      });
    return; // Will queue send on next scan once inserted
  }

  const touchCount = seq.touch_count;

  // Check if sequence is exhausted
  if (touchCount >= account.sequence_depth) {
    await supabase
      .from('invoice_reminder_sequences')
      .update({ status: 'completed', stopped_reason: 'sequence_complete' })
      .eq('id', seq.id);
    return;
  }

  // Determine next touch number (1-indexed)
  const nextTouch = touchCount + 1;
  const scheduledAt = nextTouchAt(dueDateStr, account.threshold_days, nextTouch);
  const now = new Date();

  if (scheduledAt > now) return; // Not yet time

  // Queue the send via invoice-reminder-send
  const invokeRes = await fetch(
    `${Deno.env.get('SUPABASE_URL')}/functions/v1/invoice-reminder-send`,
    {
      method: 'POST',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
      },
      body: JSON.stringify({
        firm_id:         firmId,
        sequence_id:     seq.id,
        clio_invoice_id: invoiceId,
        touch_number:    nextTouch,
        access_token:    accessToken,
        invoice,
      }),
    }
  );

  if (!invokeRes.ok) {
    console.error(`invoice-reminder-send invoke failed firm=${firmId} invoice=${invoiceId} touch=${nextTouch}:`, await invokeRes.text());
  }
}

Deno.serve(async (req: Request) => {
  // Allow cron invocation (no auth) or manual trigger with service role
  console.log(`invoice-reminder-daily-scan started at ${new Date().toISOString()}`);

  const { data: accounts, error } = await supabase
    .from('invoice_reminder_accounts')
    .select([
      'firm_id', 'clio_access_token', 'clio_refresh_token', 'clio_token_expires_at',
      'threshold_days', 'sequence_depth', 'minimum_invoice_amount',
    ].join(','))
    .eq('subscription_status', 'active')
    .eq('onboarding_complete', true)
    .not('template_approved_at', 'is', null);

  if (error) {
    console.error('Failed to fetch accounts:', error);
    return new Response(JSON.stringify({ error: 'failed to fetch accounts' }), { status: 500 });
  }

  const accountList = (accounts ?? []) as Account[];
  console.log(`Processing ${accountList.length} active accounts`);

  for (const account of accountList) {
    await processAccount(account);
  }

  console.log('invoice-reminder-daily-scan complete');
  return new Response(JSON.stringify({ ok: true, accounts: accountList.length }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
