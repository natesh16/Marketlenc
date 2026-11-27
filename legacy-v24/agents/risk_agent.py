def run(pack, fundamental, technical, news, ask):
    return ask("Risk Assessment Agent",
      "Identify business, financial, valuation, liquidity, market and data-quality risks. Do not give personalized financial advice. Highlight what needs primary-source verification.",
      {"fundamental_agent":fundamental,"technical_agent":technical,"news_agent":news,
       "fundamentals":pack["fundamentals"],"technicals":pack["technicals"],"data_quality":pack["data_quality"]})
