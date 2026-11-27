import unittest, io, zipfile
from providers.xbrl_ingestion import parse_xbrl_file

XML = b"""<?xml version="1.0"?>
<xbrl xmlns="http://www.xbrl.org/2003/instance" xmlns:in="https://example.com/ind-as">
 <context id="Q1"><entity><identifier scheme="https://example.com">INE001</identifier></entity><period><startDate>2026-04-01</startDate><endDate>2026-06-30</endDate></period></context>
 <context id="FY"><entity><identifier scheme="https://example.com">INE001</identifier></entity><period><instant>2026-06-30</instant></period></context>
 <unit id="INR"><measure>iso4217:INR</measure></unit>
 <unit id="shares"><measure>xbrli:shares</measure></unit>
 <in:RevenueFromOperations contextRef="Q1" unitRef="INR" decimals="0">1200000</in:RevenueFromOperations>
 <in:ProfitLossBeforeTax contextRef="Q1" unitRef="INR" decimals="0">200000</in:ProfitLossBeforeTax>
 <in:ProfitLoss contextRef="Q1" unitRef="INR" decimals="0">150000</in:ProfitLoss>
 <in:EarningsPerShareBasic contextRef="Q1" unitRef="INR" decimals="2">3.25</in:EarningsPerShareBasic>
 <in:Assets contextRef="FY" unitRef="INR" decimals="0">9000000</in:Assets>
 <in:CustomDisclosure contextRef="Q1" unitRef="INR" decimals="0">17</in:CustomDisclosure>
</xbrl>"""

class XbrlParserTests(unittest.TestCase):
    def test_contexts_metrics_and_unmapped_preserved(self):
        parsed = parse_xbrl_file("sample.xml", XML, "TCS.NS", "consolidated")[0]
        self.assertEqual(parsed["facts_count"], 6)
        self.assertEqual(parsed["mapped_facts_count"], 5)
        q1 = next(x for x in parsed["periods"] if x["context_id"] == "Q1")
        self.assertEqual(q1["metrics"]["revenue_from_operations"]["value"], 1200000)
        self.assertEqual(q1["metrics"]["profit_before_tax"]["value"], 200000)
        self.assertEqual(q1["metrics"]["basic_eps"]["value"], 3.25)
        self.assertEqual(q1["unmapped_facts"][0]["concept"], "CustomDisclosure")
        fy = next(x for x in parsed["periods"] if x["context_id"] == "FY")
        self.assertEqual(fy["metrics"]["total_assets"]["value"], 9000000)
        self.assertEqual(parsed["source_type"], "XBRL instance")
        self.assertEqual(len(parsed["source_hash_sha256"]), 64)

    def test_zip_instance(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as zf:
            zf.writestr("instance.xml", XML)
            zf.writestr("taxonomy.xsd", b"<schema/>")
        parsed = parse_xbrl_file("filing.zip", buffer.getvalue(), "TCS.NS")
        self.assertEqual(len(parsed), 1)
        self.assertEqual(parsed[0]["source_member"], "instance.xml")

    def test_rejects_dtd(self):
        with self.assertRaises(ValueError):
            parse_xbrl_file("bad.xml", b'<!DOCTYPE x [<!ENTITY e "boom">]><x/>', "TCS")

if __name__ == "__main__":
    unittest.main()
