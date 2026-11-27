import os
import unittest
from providers.free_research_sources import fetch_fincrux, fetch_stoxim

class FreeResearchSourceTests(unittest.TestCase):
    def test_optional_providers_skip_without_keys(self):
        old_f, old_s = os.environ.pop("FINCRUX_API_KEY", None), os.environ.pop("STOXIM_API_KEY", None)
        try:
            data, status = fetch_fincrux("TCS.NS")
            self.assertIsNone(data)
            self.assertIn("not configured", status)
            data, status = fetch_stoxim("TCS.NS", "Tata Consultancy Services")
            self.assertIsNone(data)
            self.assertIn("not configured", status)
        finally:
            if old_f is not None: os.environ["FINCRUX_API_KEY"] = old_f
            if old_s is not None: os.environ["STOXIM_API_KEY"] = old_s

if __name__ == "__main__":
    unittest.main()
