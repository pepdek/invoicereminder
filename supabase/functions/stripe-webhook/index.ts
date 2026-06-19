import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

async function verifyStripeSignature(
  payload: string,
  signatureHeader: string,
  secret: string
): Promise<boolean> {
  const parts: Record<string, string[]> = {};
  for (const chunk of signatureHeader.split(',')) {
    const eq = chunk.indexOf('=');
    const k  = chunk.slice(0, eq);
    const v  = chunk.slice(eq + 1);
    if (!parts[k]) parts[k] = [];
    parts[k].push(v);
  }

  const timestamp  = parts['t']?.[0];
  const signatures = parts['v1'] ?? [];
  if (!timestamp || signatures.length === 0) return false;

  const signedPayload = `${timestamp}.${payload}`;
  const rawSecret     = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const secretBytes   = Uint8Array.from(atob(rawSecret), (c) => c.charCodeAt(0));

  const key = await crypto.subtle.importKey(
    'raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );

  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedPayload));
  const expected = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return signatures.includes(expected);
}

Deno.serve(async (req: Request) => {
  const signatureHeader = req.headers.get('stripe-signature');
  if (!signatureHeader) {
    return new Response('No stripe-signature header', { status: 400 });
  }

  const body   = await req.text();
  const secret = (Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '').trim();

  const valid = await verifyStripeSignature(body, signatureHeader, secret);
  if (!valid) {
    console.error('Webhook signature verification failed');
    return new Response('Webhook signature verification failed', { status: 400 });
  }

  const event = JSON.parse(body) as { type: string; data: { object: Record<string, unknown> } };
  console.log(`Stripe event: ${event.type}`);

  switch (event.type) {

    case 'checkout.session.completed': {
      const session = event.data.object as {
        metadata?: { app?: string };
        customer?: string;
        subscription?: string;
        id: string;
      };
      if (session.metadata?.app !== 'invoice_reminder') break;

      await supabase
        .from('invoice_reminder_accounts')
        .update({
          stripe_customer_id:     session.customer ?? null,
          stripe_subscription_id: session.subscription ?? null,
          subscription_status:    'active',
        })
        .eq('stripe_customer_id', session.customer ?? '');

      console.log(`checkout.session.completed: customer=${session.customer}`);
      break;
    }

    case 'customer.subscription.updated': {
      const sub = event.data.object as { id: string; status: string };
      await supabase
        .from('invoice_reminder_accounts')
        .update({ subscription_status: sub.status })
        .eq('stripe_subscription_id', sub.id);
      console.log(`subscription.updated: ${sub.id} status=${sub.status}`);
      break;
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object as { subscription: string };
      await supabase
        .from('invoice_reminder_accounts')
        .update({ subscription_status: 'past_due' })
        .eq('stripe_subscription_id', invoice.subscription);
      console.log(`payment_failed: sub=${invoice.subscription} — sends suspended`);
      break;
    }

    case 'customer.subscription.deleted': {
      const sub = event.data.object as { id: string };

      await supabase
        .from('invoice_reminder_accounts')
        .update({ subscription_status: 'canceled' })
        .eq('stripe_subscription_id', sub.id);

      // Terminate all active sequences for this firm
      const { data: account } = await supabase
        .from('invoice_reminder_accounts')
        .select('firm_id')
        .eq('stripe_subscription_id', sub.id)
        .maybeSingle();

      if (account) {
        const { firm_id } = account as { firm_id: string };
        await supabase
          .from('invoice_reminder_sequences')
          .update({ status: 'stopped', stopped_reason: 'subscription_canceled' })
          .eq('firm_id', firm_id)
          .eq('status', 'active');
        console.log(`subscription.deleted: firm=${firm_id} — all sequences terminated`);
      }
      break;
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
