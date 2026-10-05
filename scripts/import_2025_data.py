"""Import data from 'US 2025 Feature Comparison.xlsx' into Supabase '2025_data' table.

Usage:
    python -m scripts.import_2025_data
"""
import os
import sys
import logging
from typing import List, Dict, Any
from pathlib import Path
from dotenv import load_dotenv
import openpyxl
from supabase import create_client

# Setup logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("import_2025_data")

# Load environment
load_dotenv()
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_SECRET_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_PUBLISHABLE_KEY")
EXCEL_PATH = Path(r"c:\Desktop\Coding Projects\FCRI_Benchmarking\US 2025 Feature Comparison.xlsx")
MIGRATION_PATH = Path(r"c:\Desktop\Coding Projects\FCRI_Benchmarking\migrations\create_2025_data.sql")

NUMERIC_COLUMNS = {"msrp", "dr_wt", "as_wt", "mid_row_wt", "rr_row_wt", "total_weight"}


def normalize_col(header: str) -> str:
    h = header.lower().replace(" ", "_").replace("/", "_").replace("-", "_").replace("'", "").replace("(", "").replace(")", "")
    mapping = {
        "trim_matl": "trim_matl",
        "dr_memory_position_count": "dr_memory_position_count",
        "as_memory_position_count": "as_memory_position_count",
        "mid_f_d": "mid_f_d",
        "mid_zero_g": "mid_zero_g",
    }
    return mapping.get(h, h)


def try_create_table_via_postgres():
    """If database connection info is available, execute DDL directly."""
    db_url = os.getenv("SUPABASE_DB_URL")
    db_password = os.getenv("POSTGRES_PASSWORD") or os.getenv("SUPABASE_DB_PASSWORD")
    if not db_url and not db_password:
        return False

    try:
        import psycopg2
        if db_url:
            conn = psycopg2.connect(db_url, connect_timeout=10)
        else:
            ref = SUPABASE_URL.split("//")[1].split(".")[0]
            conn = psycopg2.connect(
                host=f"db.{ref}.supabase.co",
                port=5432,
                user="postgres",
                password=db_password,
                dbname="postgres",
                connect_timeout=10,
            )
        sql = MIGRATION_PATH.read_text(encoding="utf-8")
        with conn.cursor() as cur:
            cur.execute(sql)
        conn.commit()
        conn.close()
        logger.info("Successfully created/verified '2025_data' table via PostgreSQL connection.")
        return True
    except Exception as exc:
        logger.warning("Could not execute DDL via direct PostgreSQL connection: %s", exc)
        return False


def load_excel_records() -> List[Dict[str, Any]]:
    if not EXCEL_PATH.exists():
        raise FileNotFoundError(f"Excel file not found at {EXCEL_PATH}")

    logger.info("Reading %s...", EXCEL_PATH.name)
    wb = openpyxl.load_workbook(EXCEL_PATH, data_only=True)
    sheet = wb.active
    rows = list(sheet.iter_rows(values_only=True))
    if not rows:
        return []

    headers = [normalize_col(str(h)) for h in rows[0]]
    records = []

    for row in rows[1:]:
        # Skip completely empty rows
        if not any(row):
            continue
        rec = {}
        for col_name, val in zip(headers, row):
            if val is None:
                rec[col_name] = None
            elif col_name in NUMERIC_COLUMNS:
                try:
                    if isinstance(val, str):
                        clean_v = val.replace("$", "").replace(",", "").strip()
                        rec[col_name] = float(clean_v) if clean_v else None
                    else:
                        rec[col_name] = float(val)
                except Exception:
                    rec[col_name] = None
            else:
                rec[col_name] = str(val).strip()
        records.append(rec)

    logger.info("Loaded %d data rows from Excel.", len(records))
    return records


def insert_records(records: List[Dict[str, Any]]):
    client = create_client(SUPABASE_URL, SUPABASE_KEY)
    table_name = "2025_data"

    # Verify table existence
    try:
        client.table(table_name).select("id").limit(1).execute()
    except Exception as exc:
        if "PGRST205" in str(exc) or "schema cache" in str(exc).lower() or "not find the table" in str(exc).lower():
            logger.error("\n" + "="*70)
            logger.error("TABLE '2025_data' DOES NOT EXIST YET IN SUPABASE!")
            logger.error("Please run the SQL migration located at:")
            logger.error("  migrations/create_2025_data.sql")
            logger.error("in your Supabase SQL Editor: https://supabase.com/dashboard")
            logger.error("="*70 + "\n")
            sys.exit(1)
        raise

    logger.info("Inserting %d rows into Supabase table '%s' in batches of 100...", len(records), table_name)
    batch_size = 100
    inserted_count = 0

    for i in range(0, len(records), batch_size):
        batch = records[i:i + batch_size]
        res = client.table(table_name).insert(batch).execute()
        inserted_count += len(res.data)
        logger.info("Progress: %d / %d records inserted...", inserted_count, len(records))

    logger.info("SUCCESS: Inserted all %d records into table '%s'.", inserted_count, table_name)


def main():
    if not SUPABASE_URL or not SUPABASE_KEY:
        logger.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in .env")
        sys.exit(1)

    try_create_table_via_postgres()
    records = load_excel_records()
    if not records:
        logger.warning("No records to insert.")
        return
    insert_records(records)


if __name__ == "__main__":
    main()
