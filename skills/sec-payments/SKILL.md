---
name: sec-payments
description: Check and fix payments in apps built with Claude, mainly Stripe, and the same patterns for Paddle, Lemon Squeezy and PayPal. Covers prices and amounts set on the server, Checkout Sessions created server-side, webhook signature verification on the raw body, fulfilment from webhooks rather than the success page, duplicate and replayed events, idempotency keys, subscription status checked on the server, test and live keys kept apart, and never handling card numbers yourself. Use when an app takes payments or has paid plans, when asked about Stripe or webhook security, or as part of sec-review.
---

# Payments

The bugs here are about trust. The browser says "I paid £0.01 for the £99 plan", the success page says "payment complete", or an unsigned webhook says "subscription active", and the app believes it. Each of those gives away the product or lets someone change other people's plans. Card data itself is rarely the issue, because Stripe Checkout and Elements keep card numbers off your servers.

Facts below were checked against Stripe documentation in December 2026.

## How to use this skill

1. **Find the payment code:** search for `stripe`, `checkout.sessions.create`, `paymentIntents`, `webhook`, `constructEvent`, `whsec_`, `price`, `amount`, `subscription`, `success_url`, and the equivalents for other providers.
2. **Trace one purchase end to end.** Who decides the price? Where is the session created? What marks the order paid or the plan active? Where is that state read when deciding access?
3. Go through the sections below, fix, test with Stripe's test mode and the Stripe CLI, and report.

---

## 1. The server decides the price

- **Create Checkout Sessions and PaymentIntents on the server** with Price IDs or amounts looked up server-side ([Stripe Checkout](https://docs.stripe.com/payments/accept-a-payment?payment-ui=checkout&ui=stripe-hosted)). The browser sends what it wants to buy (a plan key or product id and a quantity), never the price.
- **An amount, price or currency taken from the request body** is a **blocker**.
- **Validate quantities and coupon codes** on the server. A quantity is a whole number from 1 to a sensible maximum (`z.number().int().min(1).max(50)`). A quantity of `-1` can turn a line into a credit and cut the total, and `0` or `0.5` can put a free item in the order, so these are refused with 400. Check this in your own cart and order code as well as in what you send to Stripe, because the order total your app saves and shows is yours. Codes the user isn't entitled to are refused too. A quantity or total the server never checks is a **blocker** when it changes what is charged.
- **Tie the session to the user:** set `client_reference_id` or `metadata.user_id` from the verified session on the server, not from a request field.

## 2. Coupons, credits and anything single-use

A check followed by a separate write is a race. "Has this coupon been used? No. Mark it used." works for one click, but ten requests sent at the same moment all pass the check before any of them writes. That's how a single-use coupon gets redeemed ten times, or a balance of 100 credits pays for ten 100-credit items ([OWASP Business Logic Abuse, race conditions](https://owasp.org/www-project-top-10-for-business-logic-abuse/)).

- **Make the check and the write one atomic step in the database:**
  - A conditional update that only succeeds once: `update coupons set used_at = now(), used_by = $user where code = $code and used_at is null returning id`. No row back means it was already used.
  - A unique constraint, so the second insert fails: `unique (coupon_id, user_id)` on a redemptions table for once-per-user codes.
  - Balances move in one statement that checks them: `update accounts set credits = credits - $cost where id = $user and credits >= $cost returning credits`. Never read the balance, subtract in code, then write it back.
  - Several steps that must happen together go in one transaction or a Postgres function called through `rpc()`.
- **Never trust the browser to say a code is valid** or how much it's worth. The server looks the code up and applies the discount.
- A single-use code, gift card, referral bonus, free trial or credit balance that a parallel burst can spend twice is a **blocker** when it gives away money or product, and **major** otherwise.
- Stripe's own promotion codes enforce their limits on Stripe's side. The risk is codes and credits your app tracks itself.

## 3. Webhooks are verified

- **Verify the `Stripe-Signature` header** with `stripe.webhooks.constructEvent(rawBody, signature, endpointSecret)` ([Stripe webhooks](https://docs.stripe.com/webhooks)). An unverified webhook endpoint lets anyone POST a fake `checkout.session.completed`. **Blocker.**
- **Use the raw body.** Parsing JSON first breaks verification, and the usual "fix" is to remove the check. In Next.js Route Handlers use `await req.text()`. In Express use `express.raw({ type: 'application/json' })` on that route, before any `express.json()`.
- **The webhook secret (`whsec_…`) lives in a server env var,** one per endpoint and environment (`sec-secrets`).
- **Don't trust event data you can re-fetch.** For high-value actions, retrieve the object from the Stripe API by id before acting on it.
- **Handle duplicates and order.** Stripe can deliver an event more than once and out of order. Record processed event ids and skip repeats. Make fulfilment idempotent, so marking an order paid twice does nothing the second time.
- **Return 2xx quickly** and do slow work after. Failing deliveries are retried for days, and endpoints that keep failing get disabled.
- Other providers sign webhooks too: Paddle, Lemon Squeezy and PayPal. Verify theirs the same way, with their own libraries.

## 4. Fulfil from the webhook, not the success page

- **The success page is a redirect anyone can visit.** Stripe says fulfilling only from it is unreliable. Use the `checkout.session.completed` webhook (plus `checkout.session.async_payment_succeeded` for delayed methods). Granting access because `/success?session_id=…` loaded is a **blocker** unless the server retrieves that session from Stripe, checks `payment_status === 'paid'` and checks it belongs to the user.
- **Access decisions read your database,** which the webhook updates, never a flag in `localStorage` or a query string.

## 5. Subscriptions

- **Subscription status is checked on the server** for every paid feature: `active` or `trialing`, from your own table kept in sync by webhooks (`customer.subscription.updated`, `deleted`, `invoice.payment_failed`).
- **Users can't write their own plan.** The `plan` or `is_pro` column isn't writable from the browser (`sec-database`, column grants). That's a **blocker** if it is.
- **The Customer Portal** handles plan changes and cancellations. Don't build your own unless you need to.
- **Cancellation and failed payments** actually remove access when the period ends.

## 6. Idempotency and retries

- **Send an `Idempotency-Key`** on POST requests to Stripe that create things (charges, refunds, transfers), so a retried request doesn't charge twice ([Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests)). Use a UUID tied to the action, such as the order id plus the action.
- **Double-click protection on the client** (disable the button while the request runs) is a courtesy. The idempotency key is the control.

## 7. Keys and modes

- **The secret key is server-only** (`sec-secrets`). Use a **restricted key** (`rk_…`) with only the permissions the server needs where you can.
- **Test keys in development and preview, live keys in production only.** A live key in a preview deployment means test purchases cost real money, and a leaked preview leaks the live key. **Major.**
- **Never collect card numbers in your own form fields.** Use Checkout, Payment Links or Elements, which keep you in the lightest PCI DSS self-assessment (SAQ A). Card numbers touching your server or logs is a **blocker**.

## 8. Refunds, payouts and admin

- **Refund and payout actions** are admin-only, checked on the server (`sec-access`), logged (`sec-resilience`), and use idempotency keys.
- **Turn on MFA for the Stripe account** and limit team roles. Mark it `manual`.
- **Radar rules** for fraud are worth a look if chargebacks start. Card-testing attacks hit Checkout endpoints with no rate limits (`sec-abuse`).

## How to test it

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
stripe trigger checkout.session.completed
```

Then try these against the local server:

- POST the same event body with a wrong or missing signature. Expect 400.
- Send the same event twice. Expect one fulfilment.
- Change the price in the checkout request from the browser's dev tools. The session should still charge the real price.
- Visit `/success` with a made-up session id. Expect no access.
- Send quantities of `-1`, `0` and `1.5` to the cart or checkout route. Expect 400 each time, and no change to any total.
- Redeem one single-use test coupon ten times at once with `sec-probe send --count 10` (signed in as a test user). Expect one success and nine refusals, and one row in the redemptions table.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| Price and currency set on the server | Blocker | A06 |
| Checkout Sessions/PaymentIntents created on the server | Blocker | A06 |
| Session tied to the user server-side | Major | A01 |
| Quantities are whole numbers in range, checked on the server (no -1, 0 or fractions) | Blocker | A06 |
| Coupons, credits and single-use codes spent in one atomic step (race tested) | Blocker | A06 |
| Webhook signature verified on the raw body | Blocker | A08 |
| Processed event ids recorded; fulfilment idempotent | Major | A08 |
| Fulfilment from webhook, not the success page | Blocker | A06 |
| Paid features check subscription status on the server | Blocker | A01 |
| Users can't write their own plan or credits | Blocker | A01 |
| Idempotency keys on create/refund calls | Minor | A08 |
| Live keys only in production | Major | A02 |
| Restricted key with least privilege | Minor | A01 |
| No card data in own forms, servers or logs | Blocker | A04 |
| Refunds and payouts admin-only and logged | Major | A01 |
| MFA on the Stripe account (owner confirms) | Major | A07 |

---

## Review output format

```
## Payments review: <project>

### Purchase flow
Browser sends plan key → api/checkout.ts creates session with price from PLANS → Stripe → webhook marks subscription active → features read subscriptions table

### Found
- [Blocker] api/checkout.ts:11 uses amount from the request body
- [Blocker] api/stripe-webhook.ts:6 parses JSON and never verifies the signature

### Fixed
- Price looked up from PLANS[planKey]; quantity validated 1–50
- constructEvent on await req.text(); processed_events table skips duplicates

### Proved (Stripe CLI, local)
- Forged event without signature: 400. Duplicate event: fulfilled once. Edited price in dev tools: charged £99.
```
