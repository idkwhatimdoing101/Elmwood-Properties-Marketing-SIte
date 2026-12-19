// Settings for online payments (Pay Rent, and later Pay Deposit).
// Used by both the payment form (src/components/PaymentForm.astro) and the
// server code that creates the Stripe checkout page (src/pages/api/checkout.ts),
// so the fee the tenant sees always matches the fee they're charged.

/** Card processing fee added to every online payment, as a fraction (0.03 = 3%). */
export const cardFeeRate = 0.03;

/** Smallest and largest amount (in dollars) a tenant can pay in one online payment. */
export const minPayment = 1;
export const maxPayment = 10000;

export type PaymentType = "rent" | "deposit";

export const paymentTypes: Record<PaymentType, { label: string; lineItem: string }> = {
  rent: { label: "Rent", lineItem: "Rent" },
  deposit: { label: "Security Deposit", lineItem: "Security deposit" },
};

/** Card fee in cents for a payment of `amountCents`, rounded to the nearest cent. */
export const cardFeeCents = (amountCents: number) => Math.round(amountCents * cardFeeRate);
