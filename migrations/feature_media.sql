-- On-demand seat feature pictures. Features are grouped by the picture that shows them (front seat controls, seat
-- material, ...); one row per vehicle (maker, model, year), picture group and seat type (power / manual), found when
-- someone asks. A "not_found" row remembers a search that came up empty, so the dashboard does not pay for it again
-- unless asked. Safe to run again: it only adds what is missing.
CREATE TABLE IF NOT EXISTS feature_media (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    maker TEXT NOT NULL,
    model TEXT NOT NULL,
    my TEXT NOT NULL,
    field TEXT NOT NULL,                 -- the feature whose click started the search
    trim TEXT,
    status TEXT NOT NULL CHECK (status IN ('found', 'not_found')),
    image_url TEXT,
    source_url TEXT,
    source_type TEXT,
    caption TEXT,
    page_number INT,
    searched JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE feature_media ADD COLUMN IF NOT EXISTS picture_group TEXT;
ALTER TABLE feature_media ADD COLUMN IF NOT EXISTS variant TEXT NOT NULL DEFAULT '';   -- 'power' / 'manual' / ''
ALTER TABLE feature_media ADD COLUMN IF NOT EXISTS shows JSONB DEFAULT '[]'::jsonb;    -- features the picture shows

ALTER TABLE feature_media DROP CONSTRAINT IF EXISTS feature_media_source_type_check;
ALTER TABLE feature_media ADD CONSTRAINT feature_media_source_type_check CHECK (source_type IN ('official', 'web', 'press', 'manual'));

CREATE INDEX IF NOT EXISTS idx_feature_media_group ON feature_media(maker, model, my, picture_group, variant, created_at DESC);
