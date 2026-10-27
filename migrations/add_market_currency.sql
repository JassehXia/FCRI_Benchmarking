-- Market and MSRP currency for fcri_features, so one model can be collected for several markets.
-- Existing rows become US / USD. Run once in the Supabase SQL editor.
ALTER TABLE fcri_features ADD COLUMN IF NOT EXISTS market TEXT NOT NULL DEFAULT 'US';
ALTER TABLE fcri_features ADD COLUMN IF NOT EXISTS msrp_currency TEXT NOT NULL DEFAULT 'USD';

-- Replace the (maker, model, my, trim, pt) unique key, a constraint or a plain unique index, with one that includes
-- market. Its name is looked up.
DO $$
DECLARE old_key RECORD;
BEGIN
    FOR old_key IN
        SELECT i.indexrelid::regclass::text AS index_name, c.conname
        FROM pg_index i LEFT JOIN pg_constraint c ON c.conindid = i.indexrelid AND c.conrelid = i.indrelid
        WHERE i.indrelid = 'fcri_features'::regclass AND i.indisunique AND NOT i.indisprimary
          AND (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a
               WHERE a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)) = ARRAY['maker', 'model', 'my', 'pt', 'trim']
    LOOP
        IF old_key.conname IS NOT NULL THEN
            EXECUTE format('ALTER TABLE fcri_features DROP CONSTRAINT %I', old_key.conname);
        ELSE
            EXECUTE format('DROP INDEX %s', old_key.index_name);
        END IF;
    END LOOP;
END $$;

ALTER TABLE fcri_features DROP CONSTRAINT IF EXISTS fcri_features_maker_model_my_trim_pt_market_key;
ALTER TABLE fcri_features ADD CONSTRAINT fcri_features_maker_model_my_trim_pt_market_key
    UNIQUE (maker, model, my, trim, pt, market);
