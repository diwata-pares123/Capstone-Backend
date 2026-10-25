-- GAP FIX: Business Owner's Settings -> Business tab was a placeholder with
-- zero backend behind it ("Business-specific settings such as branch
-- details, operating hours, and tax information can be configured here" --
-- confirmed no table/endpoint existed anywhere). Singleton table (one
-- business, one row) -- no FK needed, same no-FK pattern as every other
-- table this session. RLS enabled, zero policies -- admin-client-only,
-- authorization enforced by the gateway's @Roles() guard, same pattern as
-- system.action_log/notifications.
create table if not exists core.business_settings (
  business_id uuid primary key default gen_random_uuid(),
  business_name text not null,
  address text,
  contact_number text,
  email text,
  opening_time text,
  closing_time text,
  days_open text,
  tax_id text,
  tax_rate_percent numeric,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

alter table core.business_settings enable row level security;

-- GAP FIX: RLS and table-level GRANTs are separate layers in Postgres --
-- enabling RLS alone isn't enough; without this, even the admin
-- (service_role) client gets "permission denied for table" regardless of
-- RLS policies. Same grant every other admin-client-only table in this
-- codebase has (see system.notifications).
grant select, insert, update, delete on core.business_settings to authenticated, service_role;

-- Seeded with one default row -- a singleton table with zero rows would
-- make GET return null forever with nothing to PATCH against (update
-- needs an existing row to match). Placeholder values the Business Owner
-- is expected to fill in via the real tab once built.
insert into core.business_settings (business_name, address, contact_number, email, opening_time, closing_time, days_open, tax_id, tax_rate_percent)
values ('Pawsitive Pet Care', null, null, null, '09:00', '18:00', 'Monday - Saturday', null, null);
