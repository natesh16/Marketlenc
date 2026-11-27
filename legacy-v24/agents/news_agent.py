def run(pack, ask):
    return ask("News and Sentiment Agent",
      "Summarize the supplied headlines only. Preserve publisher, publication date and source URL where supplied; distinguish Google News RSS discovery from the original publisher. Do not claim to have read article bodies. Separate confirmed headline content from possible sentiment. If no headlines are supplied, say so. Do not claim to have read article bodies.",
      {"company":pack["company"],"news_headlines":pack["news"],
       "source_registry":pack.get("source_registry",[])})
