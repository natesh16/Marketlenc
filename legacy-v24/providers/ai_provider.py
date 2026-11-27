import os, json

def _configured(provider):
    key = "GEMINI_API_KEY" if provider == "gemini" else "GROQ_API_KEY"
    return bool(os.getenv(key, "").strip())

def ask_agent(agent_name, instructions, evidence):
    prompt = f"""You are the {agent_name} in an Indian equity research system.
Use ONLY the supplied evidence. Never invent missing values, company facts, prices, forecasts or citations.
Distinguish reported facts, calculations, interpretation and unknowns.
Do not issue a direct buy/sell instruction. Highlight uncertainty and data gaps.
Return concise JSON with keys: summary (string), positives (array), concerns (array),
missing_data (array), confidence (low/medium/high), evidence_used (array).
Instructions: {instructions}
Evidence JSON: {json.dumps(evidence, default=str)[:18000]}
"""
    primary = (os.getenv("AI_PRIMARY_PROVIDER", "gemini") or "gemini").strip().lower()
    if primary not in ("gemini", "groq"):
        primary = "gemini"
    order = [primary, "groq" if primary == "gemini" else "gemini"]
    errors = []
    attempted = []
    for provider in order:
        if not _configured(provider):
            errors.append(f"{provider}: API key not configured")
            continue
        attempted.append(provider)
        try:
            if provider == "gemini":
                from google import genai
                client = genai.Client(api_key=os.environ["GEMINI_API_KEY"].strip())
                model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
                response = client.models.generate_content(model=model, contents=prompt)
                text = response.text or ""
            else:
                from groq import Groq
                client = Groq(api_key=os.environ["GROQ_API_KEY"].strip())
                model = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b").strip()
                response = client.chat.completions.create(
                    model=model, messages=[{"role": "user", "content": prompt}], temperature=0.2)
                text = response.choices[0].message.content or ""
            text = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            start = text.find("{"); end = text.rfind("}")
            if start >= 0 and end > start:
                text = text[start:end + 1]
            result = json.loads(text)
            if not isinstance(result, dict):
                raise ValueError("AI response was not a JSON object")
            return result | {"provider": provider, "model": model}
        except Exception as exc:
            # Do not expose request headers, API keys, or unbounded provider traces.
            message = str(exc).replace(os.getenv("GEMINI_API_KEY", "\0"), "[redacted]")
            message = message.replace(os.getenv("GROQ_API_KEY", "\0"), "[redacted]")
            errors.append(f"{provider}: {message[:160]}")
    missing = []
    if not _configured("gemini"):
        missing.append("GEMINI_API_KEY")
    if not _configured("groq"):
        missing.append("GROQ_API_KEY")
    return {
        "summary": "AI analysis unavailable; deterministic market data is still shown.",
        "positives": [], "concerns": errors,
        "missing_data": (["Configure at least one AI provider key: " + ", ".join(missing)] if missing else
                         ["Both configured AI providers failed; inspect server logs and provider quotas."]),
        "confidence": "low", "evidence_used": [], "provider": "none",
        "attempted_providers": attempted,
    }
