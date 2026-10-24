-- ==========================================
-- MARKETING CALENDAR: marketing.content_calendar (new table)
-- Same schema as the already-live marketing.promotions — this is the
-- same domain (content planning), just a calendar instead of live
-- storefront promos. created_by is a real user_id, fixing the FE's
-- free-text 'owner' name field (same fix pattern as notifications'
-- owner identification). No FK (established no-cross-schema-FK pattern).
-- ==========================================

CREATE TABLE IF NOT EXISTS marketing.content_calendar (
  entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_date DATE NOT NULL,
  title TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('Facebook', 'Instagram', 'TikTok', 'Website', 'Email', 'In-store')),
  type TEXT NOT NULL CHECK (type IN ('Promo', 'Event', 'Educational', 'Pet Feature', 'Testimonial', 'Announcement')),
  status TEXT NOT NULL DEFAULT 'Idea' CHECK (status IN ('Idea', 'Drafting', 'Scheduled', 'Posted')),
  notes TEXT,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE marketing.content_calendar ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON marketing.content_calendar TO authenticated, service_role;
