"""Unit tests for Phase 0 Multi-Pillar Source Reconnaissance."""
import unittest
from services.agent.recon import (
    SourceCategory,
    classify_source,
    MultiSourcePlan,
    DiscoveredSource
)
from schemas.agent import CollectionRequest


class TestReconClassification(unittest.TestCase):
    def test_classify_official_consumer(self):
        cat, is_official = classify_source("https://automobiles.honda.com/pilot/specs", "Honda", ["honda.com"])
        self.assertEqual(cat, SourceCategory.CONSUMER_SPEC)
        self.assertTrue(is_official)

        cat, is_official = classify_source("https://www.toyota.com/grandhighlander/features/", "Toyota", ["toyota.com"])
        self.assertEqual(cat, SourceCategory.CONSUMER_SPEC)
        self.assertTrue(is_official)

    def test_classify_media_press_kit(self):
        # Media subdomains / newsroom domains across various brands
        cat, is_official = classify_source(
            "https://hondanews.com/en-US/honda-automobiles/releases/release-14c469388b7fed5af247fc02e2009aa7-2026-honda-pilot-specifications-features",
            "Honda", ["honda.com"]
        )
        self.assertEqual(cat, SourceCategory.MEDIA_PRESS_KIT)
        self.assertTrue(is_official)

        cat, is_official = classify_source(
            "https://pressroom.toyota.com/toyota-grand-highlander-adds-hybrid-nightshade-edition-and-le-grade-for-2025/",
            "Toyota", ["toyota.com"]
        )
        self.assertEqual(cat, SourceCategory.MEDIA_PRESS_KIT)
        self.assertTrue(is_official)

        cat, is_official = classify_source(
            "https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2025/specs/2025-Ford-Explorer-Technical-Specs.pdf",
            "Ford", ["ford.com"]
        )
        self.assertEqual(cat, SourceCategory.MEDIA_PRESS_KIT)
        self.assertTrue(is_official)

    def test_classify_order_guide(self):
        cat, is_official = classify_source(
            "https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2025/order-guides/2025_Ford_Explorer_Order_Guide.pdf",
            "Ford", ["ford.com"]
        )
        self.assertEqual(cat, SourceCategory.ORDER_GUIDE)
        self.assertTrue(is_official)

    def test_classify_benchmark_editorial(self):
        cat, is_official = classify_source("https://www.caranddriver.com/ford/explorer/specs", "Ford", ["ford.com"])
        self.assertEqual(cat, SourceCategory.BENCHMARK_EDITORIAL)
        self.assertFalse(is_official)

        cat, is_official = classify_source("https://www.kbb.com/toyota/grand-highlander/2025/", "Toyota", ["toyota.com"])
        self.assertEqual(cat, SourceCategory.BENCHMARK_EDITORIAL)
        self.assertFalse(is_official)

        cat, is_official = classify_source("https://www.motortrend.com/cars/ford/explorer/", "Ford", ["ford.com"])
        self.assertEqual(cat, SourceCategory.BENCHMARK_EDITORIAL)
        self.assertFalse(is_official)

    def test_classify_dealers_and_other_filtered_out(self):
        cat, is_official = classify_source("https://www.andersonforddouglas.com/2025-ford-explorer-trim-levels/", "Ford", ["ford.com"])
        self.assertEqual(cat, SourceCategory.OTHER)
        self.assertFalse(is_official)

        cat, is_official = classify_source("https://www.youtube.com/watch?v=aymzOuyQySk", "Honda", ["honda.com"])
        self.assertEqual(cat, SourceCategory.OTHER)
        self.assertFalse(is_official)

    def test_collection_request_has_recon(self):
        req = CollectionRequest(brand="Honda", model="Pilot", site_url="https://automobiles.honda.com/pilot")
        self.assertTrue(req.reconnaissance)


if __name__ == '__main__':
    unittest.main()

