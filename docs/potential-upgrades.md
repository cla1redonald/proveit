# Potential upgrades

Ideas ProveIt could pick up later. None of them is live or planned.

## A paid bundle on the website

ProveIt is not a paid product. The website once had code for a one-off £4.99 bundle, which was never switched on and never sold anything. It was removed in [#118](https://github.com/cla1redonald/proveit/pull/118).

**What it did:** after a Full Validation, a visitor could pay through Stripe and get an email with a product spec, a design brief and three follow-up research prompts, plus a link to a web slide deck.

**Where the code is:** the last version is commit [`caa9c0f`](https://github.com/cla1redonald/proveit/tree/caa9c0f/web), before the removal. Start from that one, not an older commit: it passes scores and kill signals to the deck, and finishes the order with Next's `after()` so the hosting doesn't cut it short.

| Part | Files in `web/` at that commit |
|---|---|
| Checkout and payment confirmation | `src/app/api/stripe/`, `src/lib/stripe.ts` |
| Orders and delivery | `src/lib/orders.ts`, `src/lib/fulfilment.ts`, `src/lib/notifications.ts` |
| Deck and documents | `src/lib/deck/`, `src/app/deck/`, `public/deck-assets/` |
| Button and pricing form | `src/components/validate/FullBundlePointer.tsx`, `src/app/api/woz-intent/` |

**Before switching it on:** a real payment through to delivery was never tested. It also needs Stripe keys, a registered webhook, the Supabase service-role key, and the orders section back in the privacy page. The empty `orders` table is described in `web/supabase/migrations/0001_create_orders_table.sql`.
