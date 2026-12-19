// Creates a Stripe Checkout page with the payment amount already filled in,
// then hands its link back to the payment form, which sends the tenant there.
// Card details are entered only on Stripe's page and never reach this site.
//
// The Stripe secret key is kept out of the code:
//   - live site:  npx wrangler secret put STRIPE_SECRET_KEY
//   - local test: put STRIPE_SECRET_KEY=sk_test_... in a .dev.vars file (git-ignored)
import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildingContent } from "../../data/buildings";
import {
  cardFeeCents,
  maxPayment,
  minPayment,
  paymentTypes,
  type PaymentType,
} from "../../data/payments";

// Runs on the server for every request (the rest of the site is pre-built pages).
export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const clean = (value: unknown, maxLength = 100) =>
  typeof value === "string" ? value.trim().slice(0, maxLength) : "";

export const POST: APIRoute = async ({ request, url }) => {
  const secretKey = (env as Record<string, string | undefined>).STRIPE_SECRET_KEY;
  if (!secretKey) return json({ error: "Online payments aren't set up yet." }, 500);

  let input: Record<string, unknown>;
  try {
    input = await request.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  const type = clean(input.type) as PaymentType;
  const name = clean(input.name);
  const email = clean(input.email, 200);
  const building = clean(input.building);
  const unit = clean(input.unit, 20);
  const amount = Number(input.amount);

  if (!(type in paymentTypes)) return json({ error: "Unknown payment type." }, 400);
  if (!name || !unit) return json({ error: "Please fill in your name and unit number." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Please enter a valid email address." }, 400);
  if (!buildingContent.some((b) => b.address === building)) return json({ error: "Please choose your building." }, 400);
  if (!Number.isFinite(amount) || amount < minPayment || amount > maxPayment) {
    return json({ error: `Please enter an amount between $${minPayment} and $${maxPayment.toLocaleString()}.` }, 400);
  }

  const amountCents = Math.round(amount * 100);
  const feeCents = cardFeeCents(amountCents);
  const totalCents = amountCents + feeCents;
  const { lineItem } = paymentTypes[type];
  const description = `${lineItem}: ${building}, Unit ${unit} (${name})`;
  // One line item for the full total (rent + fee). The tenant already saw the fee
  // split on our payment form.
  const lineItemNote = `${building}, Unit ${unit}`;

  // Stripe's API takes form-encoded fields; nested values use bracket names.
  const params = new URLSearchParams({
    mode: "payment",
    submit_type: "pay",
    "payment_method_types[0]": "card",
    customer_email: email,
    success_url: `${url.origin}/residents/payment-complete?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${url.origin}/residents/pay-${type}`,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(totalCents),
    "line_items[0][price_data][product_data][name]": lineItem,
    "line_items[0][price_data][product_data][description]": lineItemNote,
    "payment_intent_data[description]": description,
  });
  // Saved on both the checkout and the payment, so it shows in the Stripe dashboard.
  const metadata = { type, name, building, unit };
  for (const [key, value] of Object.entries(metadata)) {
    params.set(`metadata[${key}]`, value);
    params.set(`payment_intent_data[metadata][${key}]`, value);
  }

  const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const session = (await stripeResponse.json()) as { url?: string; error?: { message?: string } };

  if (!stripeResponse.ok || !session.url) {
    console.error("Stripe checkout error:", session.error?.message ?? stripeResponse.status);
    return json({ error: "We couldn't start the payment. Please try again or call the office." }, 502);
  }
  return json({ url: session.url });
};
