import os
import time
import httpx
from dotenv import load_dotenv
from supabase import create_client, Client

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = (
    os.getenv("SUPABASE_SECRET_KEY")
    or os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    or os.getenv("SUPABASE_PUBLISHABLE_KEY")
)

if os.getenv("DB_HOST"):
    # AWS: RDS Postgres behind the same query-builder calls (see db_postgres.py). Render and local runs use Supabase.
    import psycopg
    from db_postgres import PostgresClient
    supabase = PostgresClient(host=os.environ["DB_HOST"], dbname=os.getenv("DB_NAME", "fcri"),
                              user=os.getenv("DB_USER", "fcri_admin"), password=os.getenv("DB_PASSWORD"),
                              sslmode="require", connect_timeout=10)
    TRANSPORT_ERRORS = (httpx.TransportError, psycopg.OperationalError)
else:
    if not SUPABASE_URL or not SUPABASE_KEY:
        raise ValueError("Missing Supabase credentials in .env file.")
    supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
    TRANSPORT_ERRORS = (httpx.TransportError,)


def execute_retry(query):
    """Retry transport failures only; callers must use reads or idempotent writes."""
    for attempt in range(3):
        try:
            return query.execute()
        except TRANSPORT_ERRORS:
            if attempt == 2:
                raise
            time.sleep(attempt + 1)
