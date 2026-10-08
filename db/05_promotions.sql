-- ==========================================
-- PROMOTIONS
-- Adds: marketing.promotions
-- Convention: PK only, no FK constraints — same as every other migration
-- in this project.
-- Field names and shape match Capstone-Frontend's actual
-- hooks/usePromotions.js exactly (image, alt, heading, text, btnText,
-- services, requiresAuth) — NOT the broader "title/description/date
-- range/active" shape first described; that didn't match the real,
-- already-running frontend code. No date range or active/inactive flag
-- exists in the frontend today — removing a promotion is a DELETE, same
-- as the frontend's own remove behavior.
-- Owner microservice: QR Tracking Service (same reasoning as facility
-- care — small new domain, not worth a dedicated microservice).
-- ==========================================

CREATE SCHEMA IF NOT EXISTS marketing;

CREATE TABLE IF NOT EXISTS marketing.promotions (
    promotion_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    image          TEXT,
    alt            TEXT,
    heading        VARCHAR(200) NOT NULL,
    text           TEXT,
    btn_text       VARCHAR(50) DEFAULT 'Learn More',
    services       TEXT[] DEFAULT '{}',   -- FE route keys: pawlor, pawtel, daycare, pawcademy, vet, shop
    requires_auth  BOOLEAN DEFAULT false,
    created_by     UUID NOT NULL,
    created_at     TIMESTAMPTZ DEFAULT now(),
    updated_at     TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE marketing.promotions ENABLE ROW LEVEL SECURITY;

-- Everyone reads (this is public marketing content, already shown
-- unauthenticated on LandingPage.jsx today). Only Business Owner (1) and
-- Manager (5) write.
CREATE POLICY "Everyone reads promotions" ON marketing.promotions
  FOR SELECT USING (true);
CREATE POLICY "BO/Manager manage promotions" ON marketing.promotions
  FOR ALL USING (core.get_user_role() IN (1, 5));

GRANT USAGE ON SCHEMA marketing TO authenticated, anon, service_role;
GRANT SELECT ON marketing.promotions TO authenticated, anon, service_role;
GRANT INSERT, UPDATE, DELETE ON marketing.promotions TO authenticated, service_role;
