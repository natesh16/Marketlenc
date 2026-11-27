def run(pack, ask):
    return ask("Technical Analysis Agent",
      "Interpret price relative to 50/200-day moving averages and RSI-14. Explain trend context, do not predict guaranteed returns or invent support/resistance.",
      {"market":pack["market"],"technicals":pack["technicals"],"symbol":pack["symbol"]})
