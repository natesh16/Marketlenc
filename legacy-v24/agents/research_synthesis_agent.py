def run(pack, fundamental, technical, news, risk, ask):
    return ask("Chief Equity Research Agent",
      "Synthesize the specialist agents into a balanced research brief. State thesis, key strengths, key risks, valuation caveats, missing data and what to verify next. Never output a buy/sell/target price recommendation.",
      {"company":pack["company"],"market":pack["market"],"fundamentals":pack["fundamentals"],
       "fundamental_agent":fundamental,"technical_agent":technical,"news_agent":news,"risk_agent":risk})
