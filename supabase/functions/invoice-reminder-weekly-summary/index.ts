import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const RESEND_API = 'https://api.resend.com/emails';

interface Account {
  firm_id: string;
  sender_email: string;
  firm_name: string;
}

interface Sequence {
  id: string;
  client_display_name: string;
  invoice_amount: number;
  invoice_due_date: string;
  status: string;
  touch_count: number;
  last_touch_at: string | null;
  stopped_reason: string | null;
  clio_invoice_id: string;
}

function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

function daysSince(dateStr: string): number {
  const d = new Date(dateStr);
  return Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
}

async function generateAndSendSummary(account: Account) {
  const firmId = account.firm_id;
  const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  // Active sequences
  const { data: activeSeqs } = await supabase
    .from('invoice_reminder_sequences')
    .select('id,client_display_name,invoice_amount,invoice_due_date,touch_count,last_touch_at,clio_invoice_id')
    .eq('firm_id', firmId)
    .eq('status', 'active');

  // Paid sequences this week
  const { data: paidSeqs } = await supabase
    .from('invoice_reminder_sequences')
    .select('client_display_name,invoice_amount,created_at,last_touch_at')
    .eq('firm_id', firmId)
    .eq('status', 'completed')
    .eq('stopped_reason', 'paid')
    .gte('last_touch_at', oneWeekAgo);

  // Total AR recovered this month (paid sequences with last touch this month)
  const { data: monthlyPaid } = await supabase
    .from('invoice_reminder_sequences')
    .select('invoice_amount')
    .eq('firm_id', firmId)
    .eq('status', 'completed')
    .eq('stopped_reason', 'paid')
    .gte('last_touch_at', startOfMonth);

  const totalRecoveredCents = (monthlyPaid ?? []).reduce(
    (sum, s) => sum + ((s as { invoice_amount: number }).invoice_amount ?? 0), 0
  );

  const activeList  = (activeSeqs ?? []) as Sequence[];
  const paidList    = (paidSeqs  ?? []) as (Sequence & { created_at: string })[];

  // Generate action tokens for each active sequence
  const tokenInserts = activeList.flatMap((seq) => [
    { firm_id: firmId, sequence_id: seq.id, action: 'pause' },
    { firm_id: firmId, sequence_id: seq.id, action: 'view' },
  ]);

  let tokenRows: { sequence_id: string; action: string; token: string }[] = [];
  if (tokenInserts.length > 0) {
    const { data } = await supabase
      .from('invoice_reminder_action_tokens')
      .insert(tokenInserts)
      .select('sequence_id,action,token');
    tokenRows = (data ?? []) as { sequence_id: string; action: string; token: string }[];
  }

  function getToken(sequenceId: string, action: string): string {
    const row = tokenRows.find((r) => r.sequence_id === sequenceId && r.action === action);
    return row?.token ?? '';
  }

  const baseUrl = 'https://kaitfbrbvsmggfxgeiub.supabase.co/functions/v1/invoice-reminder-action';

  // Build plain text email
  const activeCount = activeList.length;
  const totalRecovered = formatCurrency(totalRecoveredCents);

  const lines: string[] = [
    `Subject: Invoice Reminder — ${activeCount} invoice${activeCount !== 1 ? 's' : ''} active, ${totalRecovered} recovered this month`,
    '',
  ];

  if (activeList.length > 0) {
    lines.push('Active sequences this week:');
    lines.push('');
    for (const seq of activeList) {
      const daysSinceSend = seq.last_touch_at ? daysSince(seq.last_touch_at) : null;
      const touchLine     = seq.touch_count > 0
        ? `Touch ${seq.touch_count} sent ${daysSinceSend} day${daysSinceSend !== 1 ? 's' : ''} ago`
        : 'Not yet sent';
      const pauseToken = getToken(seq.id, 'pause');
      const viewToken  = getToken(seq.id, 'view');
      lines.push(`  ${seq.client_display_name} — ${formatCurrency(seq.invoice_amount)} — ${touchLine}`);
      if (pauseToken) lines.push(`  Pause: ${baseUrl}?token=${pauseToken}&action=pause`);
      if (viewToken)  lines.push(`  View email: ${baseUrl}?token=${viewToken}&action=view`);
      lines.push('');
    }
  } else {
    lines.push('No active sequences this week.');
    lines.push('');
  }

  if (paidList.length > 0) {
    lines.push('Paid since last summary:');
    lines.push('');
    for (const seq of paidList) {
      const daysToPayment = seq.created_at && seq.last_touch_at
        ? Math.floor(
            (new Date(seq.last_touch_at).getTime() - new Date(seq.created_at).getTime()) /
            (1000 * 60 * 60 * 24)
          )
        : null;
      const payLine = daysToPayment !== null
        ? `Paid after ${daysToPayment} day${daysToPayment !== 1 ? 's' : ''}`
        : 'Paid';
      lines.push(`  ${seq.client_display_name} — ${formatCurrency(seq.invoice_amount)} — ${payLine}`);
    }
    lines.push('');
  }

  lines.push(`Total AR recovered this month: ${totalRecovered}`);
  lines.push('');
  lines.push('—');
  lines.push('');
  lines.push('Your trust balances are next.');
  lines.push('One alert. No bar complaints.');
  lines.push('Trust Account Alert by LawStack — trustalert.lawstack.co');

  const bodyText   = lines.join('\n');
  const subjectLine = `Invoice Reminder — ${activeCount} invoice${activeCount !== 1 ? 's' : ''} active, ${totalRecovered} recovered this month`;

  const resendKey = Deno.env.get('RESEND_API_KEY');
  if (!resendKey) {
    console.error('RESEND_API_KEY not set — skipping weekly summary');
    return;
  }

  const sendRes = await fetch(RESEND_API, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${resendKey}`,
      'Content-Type':  'application/json',
    },
    body: JSON.stringify({
      from:    'Invoice Reminder by LawStack <hello@lawstack.co>',
      to:      [account.sender_email],
      subject: subjectLine,
      text:    bodyText,
    }),
  });

  if (!sendRes.ok) {
    console.error(`Weekly summary send failed firm=${firmId}:`, await sendRes.text());
  } else {
    console.log(`Weekly summary sent: firm=${firmId} active=${activeCount} recovered=${totalRecovered}`);
  }
}

Deno.serve(async (_req: Request) => {
  console.log(`invoice-reminder-weekly-summary started at ${new Date().toISOString()}`);

  const { data: accounts, error } = await supabase
    .from('invoice_reminder_accounts')
    .select('firm_id,sender_email,firm_name')
    .eq('subscription_status', 'active')
    .eq('onboarding_complete', true)
    .not('template_approved_at', 'is', null);

  if (error) {
    console.error('Failed to fetch accounts:', error);
    return new Response(JSON.stringify({ error: 'failed to fetch accounts' }), { status: 500 });
  }

  const accountList = (accounts ?? []) as Account[];
  console.log(`Sending weekly summary to ${accountList.length} accounts`);

  for (const account of accountList) {
    try {
      await generateAndSendSummary(account);
    } catch (err) {
      console.error(`Weekly summary error firm=${account.firm_id}:`, err);
    }
  }

  return new Response(JSON.stringify({ ok: true, sent: accountList.length }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
