-- Independent of staging_scrapes: history pruning must never delete customer feedback.
CREATE TABLE IF NOT EXISTS vehicle_verbatims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    maker TEXT NOT NULL,
    model TEXT NOT NULL,
    my TEXT NOT NULL,
    market TEXT NOT NULL DEFAULT 'US' CHECK (market = 'US'),
    quote TEXT NOT NULL,
    topic TEXT NOT NULL CHECK (topic IN ('cushion', 'lumbar', 'thermal', 'second_row', 'passenger', 'durability')),
    sentiment TEXT NOT NULL CHECK (sentiment IN ('positive', 'negative', 'neutral')),
    source_category TEXT NOT NULL CHECK (source_category IN ('owner', 'expert')),
    source_name TEXT NOT NULL,
    source_url TEXT NOT NULL CHECK (source_url ~ '^https?://'),
    identity_excerpt TEXT NOT NULL,
    trim TEXT,
    publication_date DATE,
    retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    dedup_key TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS vehicle_verbatims_vehicle ON vehicle_verbatims(maker, model, my, market);
ALTER TABLE vehicle_verbatims ENABLE ROW LEVEL SECURITY;

-- Concurrent collections share the same ten-quote ceiling.
CREATE OR REPLACE FUNCTION limit_vehicle_verbatims() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.maker || '|' || NEW.model || '|' || NEW.my || '|' || NEW.market, 0));
    IF (SELECT count(*) FROM vehicle_verbatims
        WHERE maker = NEW.maker AND model = NEW.model AND my = NEW.my AND market = NEW.market) >= 10 THEN
        RETURN NULL;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS vehicle_verbatims_limit ON vehicle_verbatims;
CREATE TRIGGER vehicle_verbatims_limit BEFORE INSERT ON vehicle_verbatims
FOR EACH ROW EXECUTE FUNCTION limit_vehicle_verbatims();
