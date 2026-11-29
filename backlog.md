# Backend Backlog

Open items only — see CLAUDE.md for standing workflow rules and confirmed architecture facts.

## 1. SonarQube `typescript:S7503` — async methods with no `await`

251 confirmed matches across 23 files (22 gateway/microservice controllers + `auth.service.ts`, `health.service.ts`, `custom-throttler.guard.ts`), found via a full-codebase sweep. Every match is a pure single-return-statement proxy method (`return this.xClient.send(...)` or `return this.service.method(...)`) with zero `await` in the body — the fix is removing the unnecessary `async` keyword, behavior-preserving (Nest resolves the return value identically either way).

**Status**: scoped and ready, not started. A handful of adjacent Sonar fixes were done opportunistically while working other tasks (2 optional-chain fixes in `qr-tracking.service.ts`, 1 optional-chain + 1 nested-ternary + 1 await-in-loop fix in `booking.service.ts`, the `eslint.config.mjs` `tseslint.config()` deprecation) — the 251 S7503 matches themselves are untouched.

**Also pending from the same request**: `typescript:S1128` (unused imports) and any other genuine Sonar-rule-coded IDE diagnostics — not yet searched for.

## 2. QR backfill — ~1,390 historical pets missing `qr_code_id` (partially resolved)

**The root cause is now fixed.** `createPetProfile` ([qr-tracking.service.ts](apps/qr-tracking/src/qr-tracking.service.ts)) used to leave `qr_code_id` null at creation, relying on a separate FE follow-up call (`MyPetPage.jsx`'s `generateQrCode`) that was explicitly "best-effort" — wrapped in a try/catch that silently fell back to a fake local QR on any failure, never blocking pet save. That's confirmed as the actual mechanism that produced this backlog, and it would have kept growing it. QR generation is now folded directly into the same insert as pet creation (same `qr_code_id`/`qr_code_url` logic `generatePetQrCode` already used) — atomic, no separate network call, nothing left to silently fail. Live-verified: a real pet created through the actual API now gets a real `qr_code_id` immediately, no follow-up call needed. Full regression pass (`qr-tracking-pets.spec.ts`, `qr-tracking-workflow.spec.ts`, `regression-bugs.spec.ts`) — 12/12 passed. RLS/architecture unaffected (no new constraint, no gateway contract change).

**The existing backfill itself (~1,390 pets, including 22 real-account pets whose Front Desk check-in silently fake-succeeds today) is explicitly declined, not scheduled.** User's call: all pets/accounts in this environment get wiped before the system is handed to the real business owner anyway, so backfilling data that won't exist at handoff isn't worth doing. Not an oversight — a deliberate decision, same category as the 1,003 declined test-booking rows below.

## 3. Audit other UPDATE/DELETE handlers for the silent-success-on-0-rows pattern

Confirmed and fixed in cart update/remove (`inventory-service.service.ts`) this session — a `.update()`/`.delete()` that doesn't check matched rows reports fake `{success: true}` on 0 matched rows. Other mutation handlers across the codebase haven't been individually re-audited; worth spot-checking live rather than assuming "endpoint exists = endpoint works."

**Confirmed second instance, 2026-11-29**: `markInquiriesNotified` in `qr-tracking.service.ts` (`PATCH /inquiries/notified`) does `.update({client_notified: true}).in('inquiry_id', payload.inquiryIds)` with no `.select()`/row-count check — passing entirely bogus/nonexistent inquiry IDs still returns `{success: true}`, live-verified, not a 404 or any other signal that nothing actually matched. The retroactive integration test for this endpoint documents the real behavior (asserts 200/success even for fake IDs) rather than an idealized one. Not fixed here — same deferred scope as this item's general audit.

## 4. Grooming Supplies — demo seed data needs replacing with the real catalog

`inventory.grooming_supplies` was seeded with 14 placeholder rows (confirmed mock/demo by the FE team — mirrors the frontend's old local `DEMO_SUPPLIES` list) solely so the Groomer's "Use 1" / "Request Restock" / "Update Condition" actions had real rows to act on. Stock counts and conditions are not real inventory counts.

- **Easy today**: stock/condition changes (existing `PATCH` endpoints), adding new real items (`POST /inventory/grooming-supplies`, Manager/BO-only, built this session).
- **Not yet self-service**: renaming an existing item, changing its unit, or removing a demo item that doesn't match the real catalog — no edit or delete endpoint exists yet. Swapping in the real list currently needs a direct DB migration.
- **Next step once the business provides the real list**: either (a) build a `PATCH`/`DELETE` for this resource, or (b) do a one-time migration swap, same approach as the original seed.

## 5. Pet edit — `triggers`/`compatibility` silently stripped, `disability` has no column at all

Confirmed via direct DB schema check + code read: `core.pets` already has real `triggers` and `compatibility` columns, and `qr-tracking.service.ts`'s `updatePetProfile` (line 158) already accepts arbitrary fields generically (`Record<string, any>`, no allowlist) and even encrypts `triggers` on write. But the gateway's `UpdatePetDto` ([update-pet.dto.ts](apps/api/src/dto/qr-tracking/update-pet.dto.ts)) never declares `triggers` or `compatibility`, and the global `ValidationPipe` runs with `whitelist: true` ([main.ts:68](apps/api/src/main.ts#L68)) — so both fields get silently stripped before the service ever sees them, even though the DB and service-layer support already exists.

- **Small fix**: add `triggers` and `compatibility` to `UpdatePetDto` (same pattern as the other optional string fields already there) — unblocks two already-encrypted/already-supported columns with a DTO-only change.
- **Bigger fix**: `disability` has no backing column on `core.pets` at all (confirmed via full column list) — needs an actual migration before any DTO/service change.
- **Not a backend gap**: the FE comment at `App.jsx:1375-1380` also lists `ownerName`/`contactNo` as "missing backend fields" for pet edit — these aren't pet attributes (they belong to the owner's `core.users` row, already resolved elsewhere via joins), so there's nothing to add here; that part of the comment is just confused, not a real gap.

## 6. Booking "client special request" notes — column exists, no write path

`booking.bookings.notes` is a real column (confirmed live) and already appears in the gateway's *response* DTO ([booking-responses.dto.ts:135](apps/api/src/dto/booking/booking-responses.dto.ts#L135)) — which is why it always shows up as `null` in every booking response today. But it's missing from `submit-booking.dto.ts` and `booking.service.ts` never reads or writes it (confirmed zero matches) — there's no way for a client to ever set it. The FE already has this exact feature built and ready (`operationsStore.js:175-188`, "Client special requests," currently 100% local-only, explicitly commented "no backend field yet"). Small fix: add `notes` to `SubmitBookingDto` (and likely `RescheduleBookingDto`), pass it through in `submitBooking`'s insert payload.

## 7. Client Inquiries — no backend resource exists at all

Front Desk's "Client Inquiries" page (PawBot's unanswered-question escalations) is fully local-only (`inquiryStore.js`) — confirmed zero matches for "inquir" anywhere across `apps/`. This is a real missing resource, not a small DTO fix — would need a new table + CRUD, likely another "ownerless" feature living in qr-tracking per the established pattern. Lower priority — only worth building if this needs to persist/sync across devices rather than stay a per-device local queue.

## 8. `/booking/my-bookings` — optional status/date-range filter params

Not built. The sort-order bug (farthest-future-first instead of soonest-upcoming-first) and the missing page-size cap were both fixed and live-verified this session (`booking.service.ts`'s `getMyBookings`, two-query upcoming/past split, capped at 500). A `status`/`date_from`/`date_to` query param set was discussed as a possible *additional*, fully-additive enhancement but was never requested as required — only raise it again if a real need for filtering (not just correct default ordering) comes up.

## 9. SECURITY — `core.roles`, `core.service_types`, `core.kennels` have RLS disabled entirely

Flagged by Supabase's own advisory, not something I was looking for. All 3 tables are fully exposed to the `anon` and `authenticated` keys — anyone holding the public anon key could read or write every row directly against Supabase, completely bypassing the gateway. **Not auto-fixed deliberately**: enabling RLS with zero policies would just block all access instead of securing it, and these tables don't yet have a decided policy shape. Needs a decision on what access each actually needs (likely: public read-only for `service_types`/`kennels` since those look like reference data; `roles` probably needs to stay readable by the app but not writable by `anon`) before applying `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` plus real policies.

## 10. Database cleanup — deferred, needs explicit criteria before any deletion

Raised during the 2026-11-28 cross-codebase QA audit. Not a code bug — no defect found causing bad data, this is pure data hygiene. Explicitly deferred by user decision ("let's just fix that later") rather than scoped now.

**Bookings/pets**: `booking.bookings` currently holds 7,108 rows, largely accumulated test/randomized data over time (per existing code comments); only 1 waiver is genuinely orphaned against that set. Before any delete/deactivate: needs (a) an explicit marker for what counts as test data (specific test account IDs? a date range? obviously fake names?), and (b) a check of every table that references a booking/pet row despite this project's deliberate no-cross-schema-FK pattern (waivers, routine completions, order/payment history) so cleanup doesn't silently orphan a dependent row. Delete outright vs. soft-deactivate/archive is also still an open call.

**Inventory**: same shape of decision needed — remove specific items outright, or deactivate via the existing `is_active=false` column (already used by `getCatalog`'s mapping) so booking/order history referencing them doesn't break. Item counts/scale not yet pulled.

## 11. `@IsBoolean()` can never actually reject invalid input, anywhere in the app

Found 2026-11-29 while writing a retroactive integration test for `PATCH /auth/me/marketing-preference`. `apps/api/src/main.ts`'s global `ValidationPipe` has `enableImplicitConversion: true`, which runs every DTO field's incoming value through class-transformer's implicit type coercion before any `class-validator` decorator checks it. For a `boolean`-typed field with no field-level `@Transform()` override, that coercion is plain JS `Boolean(value)` — which is `true` for literally every value except exactly `false`, `0`, `""`, `null`, `undefined`, `NaN`. So `@IsBoolean()` validates a value that's *already been force-coerced into a real boolean* and can never see, let alone reject, the original invalid input. Confirmed live: `PATCH /auth/me/marketing-preference` with `{"marketing_opt_in": "no thanks"}` returns `200` with `marketing_opt_in: true`, not a 400.

**Scope**: this is a property of the global pipe config, not specific to the marketing-preference DTO — every other `@IsBoolean()` field in the codebase shares it: `process-payment.dto.ts`, `care-completion.dto.ts`, `routine-completion.dto.ts`, `update-product.dto.ts`, `promotion.dto.ts`. None of them can currently reject a malformed boolean value either.

**Not fixed**: explicitly deferred by user decision (2026-11-29) while writing retroactive tests — the test for marketing-preference was updated to assert the *real* coercion behavior instead of an unreachable 400, and this gap logged here instead. A real fix needs a decision first: either scope `enableImplicitConversion` more narrowly (it also legitimately helps numeric/query-param fields, per its own comment in main.ts, so a blanket removal isn't free), or add an explicit `@Transform()` per boolean field that only accepts real booleans or the literal strings `"true"`/`"false"`, applied consistently across every affected DTO.

## Explicitly decided, not a backlog item

- **1,003 stale test-booking rows** (>460 days out, test-account-owned, `pending`/`cancelled`, no linked service_request/payment_proof) — user explicitly decided **not** to delete these. Left as-is; not scheduled for cleanup unless revisited.
- **Pet Owner cannot pay a final bill (extras) remotely, only the initial booking reservation fee** — confirmed `PATCH /billing/pay/:service_request_id` is staff-only (`@Roles(1,2)`) and `payments/proof` doesn't accept a final-bill reference type. Traced this back: it was never actually a deliberate decision (the code's own comments read as incremental bug-patching, not a reasoned choice) — but the user has now decided explicitly, for the first time, that extras get **paid in the shop, in person**. No code change needed; documenting this as the now-intentional design going forward.

## Checked and ruled out — stale FE comments, already resolved

A full sweep of the FE codebase flagged 17 files with "no backend yet"-style comments. Most were already closed by work done earlier this session; FE-side comments just hadn't been updated. Confirmed stale, no action needed: food-supply alert endpoints, weigh-in/feeding/food-supply tracking, in-app notifications (real push/websockets was a deliberate decision against, not a gap), staff assignments, cash tally, SOP checklist, marketing calendar, promo/discount approvals, waiver scan upload. Also confirmed stale: a comment claiming facility-care completions resolve to a generic "Staff Member" label instead of a real name — `qr-tracking.service.ts`'s `listCareCompletions`/`markCareCompletion` already resolve real names via admin-client lookups (same fix applied to owner_name/assigned_staff_name elsewhere this session).

## Needs a closer look, not yet confirmed either way

- **`operationsStore.js`'s local `isSlotBlocked`/`blockedSlots`** — real `createAvailabilityBlock`/`removeAvailabilityBlock`/`listAvailabilityBlocks` endpoints already exist backend-side (built this session), but it's unclear whether this FE code has actually been switched over to them yet or is still reading its own local store. FE-wiring question, not a backend gap — worth asking the FE AI directly rather than guessing.
- **`ManagerPaymentsPage.jsx`'s payment-proofs list** has no server-side search param; FE works around it with a large `page_size` client-side filter. Not a bug, optional future nice-to-have only if that list grows large enough to matter.
