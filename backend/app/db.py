import logging

from .config import SUPABASE_SECRET_KEY, SUPABASE_URL

logger = logging.getLogger(__name__)
supabase_client = None

if SUPABASE_URL and SUPABASE_SECRET_KEY:
    from supabase import create_client

    supabase_client = create_client(SUPABASE_URL, SUPABASE_SECRET_KEY)
else:
    logger.warning(
        "Supabase configuration is incomplete; the existing JSON storage remains active."
    )
