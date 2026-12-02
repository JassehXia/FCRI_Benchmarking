"""Copy every picture in Supabase Storage (vehicle-media) to S3 under media/<same path>.

Read-only on Supabase: nothing there is changed or deleted. Pictures already in S3 are skipped, so it is
safe to re-run (Render keeps uploading to Supabase until cutover).

    AWS_PROFILE=fcri python scripts/copy_media_to_s3.py [--dry-run]
"""
import os
import sys

import boto3

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from db import supabase  # noqa: E402

SOURCE = 'vehicle-media'
BUCKET = os.getenv('MEDIA_BUCKET', 'fcri-benchmarking-media-746727375622')


def files(prefix=''):
    """Yield every file path under prefix; Supabase lists one folder level at a time."""
    offset = 0
    while True:
        page = supabase.storage.from_(SOURCE).list(prefix, {'limit': 1000, 'offset': offset})
        for item in page:
            path = f"{prefix}/{item['name']}" if prefix else item['name']
            if item.get('id') is None:  # folders have no id
                yield from files(path)
            else:
                yield path, (item.get('metadata') or {}).get('mimetype') or 'image/jpeg'
        if len(page) < 1000:
            return
        offset += 1000


def main(dry_run):
    s3 = boto3.Session(profile_name=os.getenv('AWS_PROFILE', 'fcri')).client('s3', region_name='us-east-1')
    existing = {o['Key'] for p in s3.get_paginator('list_objects_v2').paginate(Bucket=BUCKET, Prefix='media/')
                for o in p.get('Contents', [])}
    copied = skipped = 0
    for path, mime in files():
        key = f'media/{path}'
        if key in existing:
            skipped += 1
            continue
        if not dry_run:
            s3.put_object(Bucket=BUCKET, Key=key, Body=supabase.storage.from_(SOURCE).download(path), ContentType=mime)
        copied += 1
        if copied % 50 == 0:
            print(f'{copied} copied...', flush=True)
    print(f"{'would copy' if dry_run else 'copied'} {copied}, already in S3 {skipped}")


if __name__ == '__main__':
    main('--dry-run' in sys.argv)
