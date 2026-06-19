import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json() as { app?: string };
    if (body.app !== 'invoice_reminder') {
      return new Response(
        JSON.stringify({ error: 'Invalid app identifier' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY');
    const priceId         = Deno.env.get('INVOICE_REMINDER_STRIPE_PRICE_ID');
    const appUrl          = 'https://invoicereminder.lawstack.co';

    if (!stripeSecretKey || !priceId) {
      console.error('Missing env vars — STRIPE_SECRET_KEY:', !!stripeSecretKey, 'INVOICE_REMINDER_STRIPE_PRICE_ID:', !!priceId);
      return new Response(
        JSON.stringify({ error: 'Stripe not configured' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const params: Record<string, string> = {
      'mode':                           'subscription',
      'payment_method_collection':      'always',
      'payment_method_types[0]':        'card',
      'line_items[0][price]':           priceId,
      'line_items[0][quantity]':        '1',
      'success_url':                    `${appUrl}/connect?session_id={CHECKOUT_SESSION_ID}`,
      'cancel_url':                     `${appUrl}/`,
      'metadata[app]':                  'invoice_reminder',
    };

    const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        'Authorization':  `Bearer ${stripeSecretKey}`,
        'Content-Type':   'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(params),
    });

    const session = await response.json() as { url?: string; id?: string; error?: { message: string } };

    if (!response.ok) {
      console.error('Stripe API error:', JSON.stringify(session));
      return new Response(
        JSON.stringify({ error: session.error?.message ?? 'Stripe session failed' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`checkout session created: ${session.id}`);

    return new Response(
      JSON.stringify({ url: session.url }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('Unexpected error:', err);
    return new Response(
      JSON.stringify({ error: 'unexpected error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
