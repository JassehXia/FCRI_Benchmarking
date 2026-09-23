import io
from pathlib import Path
from typing import Union, Optional
from db import supabase

DEFAULT_BUCKET = "vehicle-media"


def ensure_bucket_exists(bucket_name: str = DEFAULT_BUCKET, public: bool = True) -> dict[str, str]:
    """
    Checks if the specified storage bucket exists in Supabase, and creates it if missing.
    """
    try:
        existing_buckets = supabase.storage.list_buckets()
        existing_names = [b.name for b in existing_buckets]
        if bucket_name in existing_names:
            return {"status": "exists", "bucket": bucket_name}

        # Create public bucket
        res = supabase.storage.create_bucket(
            id=bucket_name,
            name=bucket_name,
            options={"public": public}
        )
        return {"status": "created", "bucket": bucket_name, "detail": str(res)}
    except Exception as e:
        # If already exists or error, handle gracefully
        if "already exists" in str(e).lower():
            return {"status": "exists", "bucket": bucket_name}
        raise e


def upload_image(
    file_source: Union[bytes, io.BytesIO, str, Path],
    destination_path: str,
    bucket_name: str = DEFAULT_BUCKET,
    content_type: str = "image/jpeg",
    upsert: bool = True,
) -> str:
    """
    Uploads an image (bytes, file path, or BytesIO) to Supabase Storage
    and returns its public CDN URL.
    """
    ensure_bucket_exists(bucket_name, public=True)

    if isinstance(file_source, (str, Path)):
        with open(file_source, "rb") as f:
            data = f.read()
    elif isinstance(file_source, io.BytesIO):
        data = file_source.getvalue()
    elif isinstance(file_source, bytes):
        data = file_source
    else:
        raise TypeError(f"Unsupported file_source type: {type(file_source)}")

    # Clean destination path (no leading slash)
    clean_dest = str(destination_path).lstrip("/")

    file_options = {
        "content-type": content_type,
        "upsert": "true" if upsert else "false",
    }

    supabase.storage.from_(bucket_name).upload(
        path=clean_dest,
        file=data,
        file_options=file_options,
    )

    return get_public_url(clean_dest, bucket_name=bucket_name)


def get_public_url(destination_path: str, bucket_name: str = DEFAULT_BUCKET) -> str:
    """
    Returns the public CDN URL for an object stored in Supabase Storage.
    """
    clean_dest = str(destination_path).lstrip("/")
    return supabase.storage.from_(bucket_name).get_public_url(clean_dest)


def download_image(destination_path: str, bucket_name: str = DEFAULT_BUCKET) -> bytes:
    """
    Downloads raw image bytes from Supabase Storage.
    """
    clean_dest = str(destination_path).lstrip("/")
    return supabase.storage.from_(bucket_name).download(clean_dest)

