-- Lets the dashboard add a new feature column to fcri_features ("+ Add feature" in the Database's trim form).
-- Only lowercase names with a group prefix (veh_, dr_, as_, fr_, mid_, rr_) are accepted; values are TEXT.
-- Run once in the Supabase SQL editor.
CREATE OR REPLACE FUNCTION add_feature_column(column_name TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF column_name !~ '^(veh|dr|as|fr|mid|rr)_[a-z][a-z0-9_]{1,40}$' THEN
        RAISE EXCEPTION 'Invalid feature column name: %', column_name;
    END IF;
    EXECUTE format('ALTER TABLE fcri_features ADD COLUMN IF NOT EXISTS %I TEXT', column_name);
    NOTIFY pgrst, 'reload schema';
END;
$$;

REVOKE ALL ON FUNCTION add_feature_column(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION add_feature_column(TEXT) TO service_role;
