import io
import unittest
import pandas as pd
from providers.india_official import parse_shareholding_file, _parse_amfi_workbook

class OfficialDataParserTests(unittest.TestCase):
    def test_shareholding_category_aggregation(self):
        payload = (b"Category,No of shares,Shareholding %\n"
                   b"Promoter and Promoter Group,600000,60.0\n"
                   b"Foreign Portfolio Investors Category I,100000,10.0\n"
                   b"Foreign Portfolio Investors Category II,50000,5.0\n"
                   b"Mutual Funds,80000,8.0\nBanks,20000,2.0\nInsurance Companies,30000,3.0\n")
        result = parse_shareholding_file("TEST_2026Q2.csv", payload)
        self.assertEqual(result["promoters_pct"], 60.0)
        self.assertEqual(result["fii_pct"], 15.0)
        self.assertEqual(result["dii_pct"], 13.0)
        self.assertEqual(result["mutual_funds_pct"], 8.0)


    def test_shareholding_xml_percentage_facts(self):
        payload = b'''<?xml version="1.0"?>
        <xbrl xmlns="http://www.xbrl.org/2003/instance">
          <context id="Q2"><period><instant>2026-09-30</instant></period></context>
          <unit id="pure"><measure>pure</measure></unit>
          <PromoterAndPromoterGroupShareholdingPercentage contextRef="Q2" unitRef="pure">52.5</PromoterAndPromoterGroupShareholdingPercentage>
          <ForeignPortfolioInvestorsCategoryIShareholdingPercentage contextRef="Q2" unitRef="pure">11.2</ForeignPortfolioInvestorsCategoryIShareholdingPercentage>
          <MutualFundsShareholdingPercentage contextRef="Q2" unitRef="pure">7.3</MutualFundsShareholdingPercentage>
        </xbrl>'''
        result = parse_shareholding_file("shareholding.xml", payload)
        self.assertEqual(result["promoters_pct"], 52.5)
        self.assertEqual(result["fii_pct"], 11.2)
        self.assertEqual(result["mutual_funds_pct"], 7.3)
        self.assertEqual(result["period"], "2026-09-30")

    def test_amfi_rank_classification(self):
        buffer = io.BytesIO()
        with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
            pd.DataFrame([
                ["AMFI categorisation"],
                ["Company Name", "Average Market Capitalization", "Rank"],
                ["Alpha Ltd", 999, 1], ["Beta Ltd", 500, 150], ["Gamma Ltd", 100, 300]
            ]).to_excel(writer, index=False, header=False)
        parsed = _parse_amfi_workbook(buffer.getvalue())
        self.assertEqual(parsed["alpha ltd"]["category"], "Large Cap")
        self.assertEqual(parsed["beta ltd"]["category"], "Mid Cap")
        self.assertEqual(parsed["gamma ltd"]["category"], "Small Cap")

if __name__ == "__main__":
    unittest.main()
