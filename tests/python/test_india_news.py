import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python-service"))

from providers import india_news  # noqa: E402
from providers.news_sentiment import analyze_headline_sentiment  # noqa: E402


class TestIndiaNews(unittest.TestCase):
    def test_clean_headline_strips_trailing_publisher(self):
        self.assertEqual(
            india_news._clean_headline("Nifty hits record high - Economic Times", "Economic Times"),
            "Nifty hits record high",
        )
        self.assertEqual(
            india_news._clean_headline("RBI holds repo rate steady", "Mint"),
            "RBI holds repo rate steady",
        )

    def test_safe_http_url_rejects_non_http_schemes(self):
        self.assertEqual(india_news._safe_http_url("https://example.com/news"), "https://example.com/news")
        self.assertEqual(india_news._safe_http_url("javascript:alert(1)"), "")
        self.assertEqual(india_news._safe_http_url(""), "")

    def test_fetch_india_news_sections_splits_and_deduplicates(self):
        india_news._SECTION_CACHE.clear()

        def fake_rss(url, publisher, _cutoff):
            if "1977021501" in url:
                return [
                    {
                        "title": "Shared Market Story",
                        "url": "https://example.com/1",
                        "publisher": publisher,
                        "published_at": "2026-12-01T10:00:00+00:00",
                        "published_ts": 100.0,
                        "source": publisher,
                    },
                    {
                        "title": "Sensex climbs 400 points",
                        "url": "https://example.com/2",
                        "publisher": publisher,
                        "published_at": "2026-12-01T09:00:00+00:00",
                        "published_ts": 90.0,
                        "source": publisher,
                    },
                ]
            return [
                {
                    "title": "Shared Market Story",
                    "url": "https://example.com/1",
                    "publisher": publisher,
                    "published_at": "2026-12-01T10:00:00+00:00",
                    "published_ts": 100.0,
                    "source": publisher,
                },
                {
                    "title": f"Headline from {url[-20:]}",
                    "url": "https://example.com/3",
                    "publisher": publisher,
                    "published_at": "2026-12-01T08:00:00+00:00",
                    "published_ts": 80.0,
                    "source": publisher,
                },
            ]

        with patch.object(india_news, "_fetch_rss_feed", side_effect=fake_rss):
            result = india_news.fetch_india_news_sections(section="all", limit=10, force_refresh=True)

        self.assertEqual(len(result["sections"]), 5)
        all_titles = [item["title"] for sec in result["sections"] for item in sec["items"]]
        self.assertEqual(all_titles.count("Shared Market Story"), 1)
        self.assertEqual(
            {sec["id"] for sec in result["sections"]},
            {"markets", "economy", "corporate", "national", "commodities"},
        )

    def test_fetch_india_news_sections_rejects_unknown_section(self):
        with self.assertRaises(ValueError):
            india_news.fetch_india_news_sections(section="unknown")

    def test_sentiment_analyzer_tags_positive_negative_and_neutral_headlines(self):
        pos = analyze_headline_sentiment("Nifty 50 surges to record high on strong FII buying")
        self.assertEqual(pos["label"], "positive")
        self.assertEqual(pos["tag"], "Positive for Market")

        neg = analyze_headline_sentiment("Sensex plunges 600 points as inflation rises and FII selling continues")
        self.assertEqual(neg["label"], "negative")
        self.assertEqual(neg["tag"], "Negative for Market")

        negated = analyze_headline_sentiment("RBI signals no rate hike as inflation cools")
        self.assertEqual(negated["label"], "positive")

        neu = analyze_headline_sentiment("SEBI schedules board meeting for next Tuesday")
        self.assertEqual(neu["label"], "neutral")


if __name__ == "__main__":
    unittest.main()
