# FE Integration Notes — read alongside `openapi-export.json`

The OpenAPI export has every endpoint's path, method, request/response shape, and tag.
This file covers the parts that don't show up there: who's allowed to call what, and the
two non-standard headers in play.

## 1. Role gating (`role_id`)

Every protected route is decorated with `@Roles(...)`. The caller's `role_id` comes from
their JWT (via `/auth/login`), not from anything the FE sends explicitly.

| role_id | Role | Can generally call |
|---|---|---|
| 1 | Business Owner | everything |
| 2 | Front Desk | most BO endpoints except owner-only inventory admin |
| 3 | Attendant/Groomer | POS, pet activity logging, feedback |
| 4 | Pet Owner | their own bookings, pets, shop orders |

Per-controller breakdown (tag → allowed roles), from the actual decorators:

- **booking** (`booking.controller.ts`): view/create/reschedule → 1,2,4; manage-list/availability → 1,2; cancel → 1,2,4 (+ confirmation, see §2)
- **billing** (`billing.controller.ts`): view bill → 1,2,4; pay → 1,2 (+ confirmation)
- **shop** (`shop.controller.ts`): customer-facing cart/checkout/orders → 4 only; staff order/catalog views → 1,2
- **inventory** (`inventory.controller.ts`): BO-only (1) for most admin actions (restock, create/edit items, analytics); 1,2 for a few shared views; 1,2,3 for stock-check
- **qr-tracking** (`qr-tracking.controller.ts`): pet profile/activity → 1,2,4 or 1,2,3 depending on the route; one BO-only route (business settings)
- **pos** (`pos.controller.ts`): 1,2,3 (BO, Front Desk, Groomer)
- **auth** (`auth.controller.ts`): most routes are public (login/register); the one `@Roles(1,2)` route is admin-side user management

A call outside these roles returns a normal `403`, not a Swagger-visible difference — the
FE needs to know this table to decide which pages/buttons to even show per role, since
Swagger won't grey out a button for you.

## 2. `@RequiresConfirmation()` — two-step mutations

Four endpoints need an explicit confirm step:
- `PATCH /booking/manage/:booking_id/cancel`
- `PATCH /billing/pay/:service_request_id`
- `POST /shop/checkout`
- `PATCH /shop/orders/:order_id/cancel`

Server enforcement is in `confirmation.guard.ts`: the **first** call (without `"confirmed": true`
in the body) should show the user a confirmation prompt FE-side; the **second** call, once they
confirm, must include `"confirmed": true` in the JSON body or it's rejected with a 4xx telling
you exactly that. This is a body field, not a header.

## 3. `Idempotency-Key` header — opt-in, not required

Global interceptor (`main.ts`, `IdempotencyInterceptor`), applies to any mutating request.
It's a no-op unless the caller sends it — nothing currently does. If the FE wants safe
retry-on-timeout behavior for a mutation (e.g. checkout, payment), send a unique
`Idempotency-Key` header per logical attempt (not regenerated on retry of the *same* attempt);
replaying the same key returns the original result instead of double-executing. Not required
to get a route working — only relevant if you want retry safety.

## 4. `X-Correlation-Id` — informational only

Every response includes an `X-Correlation-Id` header (`correlation-id.interceptor.ts`). If the
FE sends its own on a request, the backend echoes that same value back instead of generating
one. Useful for support/debugging (quote it when reporting a bug), has no effect on behavior.

## 5. Auth

`POST /auth/login` returns the JWT. Every protected route needs `Authorization: Bearer <token>`
(`@ApiBearerAuth()` on all controllers) — Swagger's "Authorize" button in the UI handles this
for manual testing; the FE needs to attach it on every request itself.

## 6. Endpoints not currently called by any FE page

Cross-checked every `src/services/*.js` file in this FE repo against the live backend
(61 total endpoints) — the 33 below are never called anywhere in this codebase right now.

**Do not build new pages/tabs/modules just to use one of these.** If an existing page you're
already wiring genuinely needs one (e.g. a cancel button on a page that already lists
bookings), wire it in. Otherwise leave it alone — note it as available, don't go looking for
a reason to use it.

- **Auth**: `GET auth/me`
- **Billing**: `GET billing/:service_request_id`, `PATCH billing/pay/:service_request_id`
- **Booking**: `GET booking/availability`, `GET booking/kennels/availability`,
  `GET booking/my-bookings`, `PATCH booking/manage/:booking_id/cancel`,
  `PATCH booking/manage/:booking_id/reschedule`
- **Inventory**: `PATCH inventory/:item_id`, `POST inventory/report/usage`,
  `GET inventory/projected-shortages`, `GET inventory/service-supplies`,
  `POST inventory/service-supplies`, `PATCH inventory/service-supplies/:mapping_id`,
  `DELETE inventory/service-supplies/:mapping_id`
- **Feedback / Reports**: `GET feedback`, `POST reports/daily-activity`,
  `POST reports/sla-compliance`
- **Tracking**: `PATCH tracking/status`, `POST tracking/check-out`, `GET tracking/kennels`
- **Shop** (entirely unwired — no shop service file exists in this FE repo yet):
  `GET shop/products`, `GET shop/wishlist`, `POST shop/wishlist`,
  `DELETE shop/wishlist/:item_id`, `GET shop/cart`, `POST shop/cart`,
  `PATCH shop/cart/:item_id`, `DELETE shop/cart/:item_id`, `POST shop/checkout`,
  `GET shop/orders`, `PATCH shop/orders/:order_id/status`,
  `PATCH shop/orders/:order_id/cancel`, `GET shop/customers`,
  `GET shop/customers/purchase-patterns`, `GET shop/customers/:user_id/purchase-summary`

## 7. One real mismatch found while building this list

`inventoryService.js`'s `getDeductionReport()` calls `inventory/report` with `method: 'POST'`,
but the backend only registers that path as `GET inventory/report`. This will currently fail —
worth fixing when that module is wired, not something to route around.

## 8. Full cross-reference summary

Checked all 24 real HTTP calls this FE repo makes (every `apiClient()` call lives in
`src/services/*.js` — confirmed no page bypasses it) against the 61 real backend routes:

- **Backend has it, FE has no module at all** → the 33 in §6. This is a one-directional gap,
  not a mismatch — nothing is broken, those features just aren't built yet.
- **FE needs something the backend doesn't provide** → none found. Every FE call maps to a
  real backend path.
- **FE calls something that doesn't match the real contract** → just the one in §7
  (`inventory/report` method mismatch). Everything else — paths, methods, body field names —
  lines up exactly, including confirming Module 1's fix is in place (`tracking/lookup/...`,
  `tracking/check-in` now use the correct prefix, not the old `qr-tracking/...` one).

## 9. What this means for you (FE AI) — three-part summary

1. **Nothing the backend is missing.** Every real HTTP call this codebase makes has a working
   backend endpoint behind it. No backend gap to work around anywhere.
2. **33 backend endpoints have no FE module yet** (§6). These are a backlog, not a bug — leave
   them alone unless you're deliberately building that module's page. Do not create a new
   page/tab/module just because an endpoint exists.
3. **One FE module is misaligned with the real backend contract**: `inventoryService.js`'s
   `getDeductionReport()` sends `method: 'POST'` to `inventory/report`; the backend only
   serves that path as `GET`. Fix is a **logic-only** change — swap `'POST'` to `'GET'` in
   that one `apiClient()` call. Do not touch the page/component that calls it, its layout, its
   props, or how/when it's invoked — the function's inputs and outputs stay identical, only
   the HTTP method it sends changes.
