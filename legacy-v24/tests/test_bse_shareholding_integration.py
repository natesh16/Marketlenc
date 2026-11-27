from pathlib import Path
from providers.india_official import parse_shareholding_file

def test_bse_itc_shareholding_xml():
    xml = Path(__file__).parent / "fixtures" / "ITC_shareholding.xml"
    parsed = parse_shareholding_file(xml.name, xml.read_bytes())
    assert parsed["symbol"] == "ITC"
    assert parsed["company_name"] == "ITC LIMITED"
    assert parsed["report_date"] == "2026-09-30"
    assert parsed["dii_pct"] == 49.82
    assert parsed["foreign_institutions_including_fdi_pct"] == 33.22
    assert parsed["fpi_category_i_pct"] == 9.27
    assert parsed["fpi_category_ii_pct"] == 1.04
    assert parsed["fii_pct"] == 10.31
    assert parsed["foreign_direct_investment_pct"] == 22.91
    assert parsed["mutual_funds_pct"] == 17.02
    assert parsed["insurance_companies_pct"] == 20.99
    assert parsed["promoters_pct"] is None
