import unittest
from providers.report_export import build_research_pdf, _normalize_pdf_text

class ReportExportTests(unittest.TestCase):
    def test_unicode_punctuation_is_normalized(self):
        cleaned = _normalize_pdf_text("debt\u2011to\u2011equity ₹27.79 52\u2011week")
        self.assertEqual(cleaned, "debt-to-equity INR 27.79 52-week")

    def test_pdf_generation(self):
        data = {
            "symbol": "TCS.NS",
            "company": {"name": "Test Company", "sector": "IT", "industry": "Software"},
            "market": {"price": 100},
            "fundamentals": {"pe": 20, "three_year_pnl": [], "quarterly_results": []},
            "shareholding": {"history": []},
            "technicals": {"rsi14": 55},
            "agents": {"synthesis": {"summary": "Test debt\u2011to\u2011equity ₹27.79"}},
            "news": [],
            "data_quality": {"known_gaps": []},
            "disclaimer": "Not investment advice"
        }
        result = build_research_pdf(data)
        self.assertTrue(result.getvalue().startswith(b"%PDF-"))

if __name__ == "__main__":
    unittest.main()
