"""
Picture storage: S3 behind CloudFront when MEDIA_BUCKET is set (AWS), otherwise Supabase Storage
(Render and local runs). Keys in S3 are "media/<path>", served at MEDIA_BASE_URL/media/<path>.
"""

import io
import os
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

    if os.getenv("MEDIA_BUCKET"):
        import boto3
        # Overwrites like upsert=True; every caller uses the default.
        boto3.client("s3").put_object(Bucket=os.environ["MEDIA_BUCKET"], Key=f"media/{clean_dest}",
                                      Body=data, ContentType=content_type)
        return get_public_url(clean_dest, bucket_name=bucket_name)

    ensure_bucket_exists(bucket_name, public=True)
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
    if os.getenv("MEDIA_BUCKET"):
        return f"{os.environ['MEDIA_BASE_URL'].rstrip('/')}/media/{clean_dest}"
    return supabase.storage.from_(bucket_name).get_public_url(clean_dest)


def download_image(destination_path: str, bucket_name: str = DEFAULT_BUCKET) -> bytes:
    """
    Downloads raw image bytes from Supabase Storage.
    """
    clean_dest = str(destination_path).lstrip("/")
    if os.getenv("MEDIA_BUCKET"):
        import boto3
        return boto3.client("s3").get_object(Bucket=os.environ["MEDIA_BUCKET"], Key=f"media/{clean_dest}")["Body"].read()
    return supabase.storage.from_(bucket_name).download(clean_dest)


def upload_from_url(
    image_url: str,
    destination_path: str,
    bucket_name: str = DEFAULT_BUCKET,
    content_type: Optional[str] = None,
    upsert: bool = True,
    timeout: float = 15.0,
) -> str:
    """
    Downloads an image from a public web URL (e.g. scraped OEM gallery URL)
    and streams it directly into Supabase Storage, returning the public CDN URL.
    """
    import httpx

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/124.0.0.0 Safari/537.36"
        )
    }

    with httpx.Client(timeout=timeout, follow_redirects=True, headers=headers) as client:
        resp = client.get(image_url)
        resp.raise_for_status()
        image_bytes = resp.content
        detected_content_type = content_type or resp.headers.get("content-type", "image/jpeg")

    return upload_image(
        file_source=image_bytes,
        destination_path=destination_path,
        bucket_name=bucket_name,
        content_type=detected_content_type,
        upsert=upsert,
    )
