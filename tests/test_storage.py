import unittest
from unittest.mock import patch, MagicMock
from services.storage import storage


class StorageBackendTests(unittest.TestCase):
    @patch.dict('os.environ', {'MEDIA_BUCKET': 'b', 'MEDIA_BASE_URL': 'https://cdn.example/'})
    def test_media_bucket_sends_uploads_to_s3_and_returns_the_cloudfront_url(self):
        s3 = MagicMock()
        with patch('boto3.client', return_value=s3), patch.object(storage, 'supabase') as supa:
            url = storage.upload_image(b'jpg', '/raw/honda/pilot/2026/a.jpg')
        self.assertEqual(url, 'https://cdn.example/media/raw/honda/pilot/2026/a.jpg')
        s3.put_object.assert_called_once_with(Bucket='b', Key='media/raw/honda/pilot/2026/a.jpg',
                                              Body=b'jpg', ContentType='image/jpeg')
        supa.storage.from_.assert_not_called()

    @patch.dict('os.environ', {}, clear=False)
    def test_without_media_bucket_uploads_still_go_to_supabase(self):
        import os
        os.environ.pop('MEDIA_BUCKET', None)
        with patch.object(storage, 'supabase') as supa, patch.object(storage, 'ensure_bucket_exists'):
            supa.storage.from_.return_value.get_public_url.return_value = 'https://x.supabase.co/a.jpg'
            url = storage.upload_image(b'jpg', 'a.jpg')
        self.assertEqual(url, 'https://x.supabase.co/a.jpg')
        supa.storage.from_.return_value.upload.assert_called_once()


if __name__ == '__main__':
    unittest.main()
