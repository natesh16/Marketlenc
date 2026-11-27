import os
import requests
import smtplib
import ssl
from email.message import EmailMessage
from flask import Flask, render_template, request, jsonify, send_file
from dotenv import load_dotenv
from orchestrator import run_research
from providers.india_official import add_shareholding_upload
from providers.xbrl_ingestion import parse_xbrl_file
from providers.persistence import enabled as persistence_enabled, save_financial_filing
from providers.report_export import build_research_pdf
from providers.free_research_sources import fetch_monitoring_snapshot
from providers.ai_provider import ask_agent

load_dotenv()
app = Flask(__name__)
app.config["JSON_SORT_KEYS"] = False
app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024

@app.get("/")
def home():
    return render_template("index.html")

@app.get("/health")
def health():
    return jsonify({"status": "ok", "version": "24.0-upload-extraction-preview",
                    "ai_provider": os.getenv("AI_PRIMARY_PROVIDER", "gemini").strip().lower()})

@app.get("/api/config/status")
def config_status():
    """Safe deployment diagnostics; never returns secret values."""
    primary = (os.getenv("AI_PRIMARY_PROVIDER") or "gemini").strip().lower()
    ai = {
        "primary": primary,
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY", "").strip()),
        "groq_configured": bool(os.getenv("GROQ_API_KEY", "").strip()),
        "gemini_model": os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
        "groq_model": os.getenv("GROQ_MODEL", "openai/gpt-oss-20b"),
        "fallback_order": [primary, "groq" if primary == "gemini" else "gemini"],
    }
    optional = {
        "tapetide_configured": bool(os.getenv("TAPETIDE_API_KEY", "").strip()),
        "fincrux_configured": bool(os.getenv("FINCRUX_API_KEY", "").strip()),
        "stoxim_configured": bool(os.getenv("STOXIM_API_KEY", "").strip()),
        "supabase_configured": persistence_enabled(),
    }
    try:
        email = _email_settings()
        email_status = {"configured": True, "provider": email["provider"],
                        "transport": "HTTPS API (TLS/443)" if email["provider"] == "resend" else "SMTP"}
    except Exception as exc:
        email_status = {"configured": False, "provider": os.getenv("EMAIL_PROVIDER", "resend"),
                        "error": str(exc)}
    return jsonify({"ai": ai, "optional_data": optional, "email": email_status,
                    "render_port_managed": True})

@app.post("/api/research")
def research():
    body = request.get_json(silent=True) or {}
    symbol = (body.get("symbol") or "").strip().upper()
    if not symbol:
        return jsonify({"error": "Provide an NSE ticker such as TCS.NS"}), 400
    try:
        result = run_research(symbol)
        return jsonify(result)
    except Exception as exc:
        app.logger.exception("Research failed")
        return jsonify({"error": str(exc)}), 502

@app.post("/api/shareholding/upload")
def upload_shareholding():
    symbol = (request.form.get("symbol") or "").strip().upper()
    files = request.files.getlist("files")
    if not symbol or not files:
        return jsonify({"error": "Provide a stock symbol and one or more NSE/BSE CSV, XLSX, XML/XBRL or ZIP filing exports."}), 400
    accepted, errors = [], []
    for file in files:
        if not file.filename: continue
        try:
            accepted.append(add_shareholding_upload(symbol, file.filename, file.read()))
        except Exception as exc:
            errors.append({"file": file.filename, "error": str(exc)})
    if not accepted:
        return jsonify({"error": "No shareholding files could be imported.", "details": errors}), 400
    return jsonify({"status": "imported", "symbol": symbol, "imported": accepted, "errors": errors,
                    "storage": "Supabase Postgres" if persistence_enabled() else "in-memory only",
                    "note": "Shareholding history persists in Supabase." if persistence_enabled() else "Uploads are held in application memory and will be lost on a server restart. Configure Supabase to persist filings."})


@app.post("/api/financial-filings/upload")
def upload_financial_filings():
    symbol = (request.form.get("symbol") or "").strip().upper()
    basis = (request.form.get("basis") or "unspecified").strip().lower()
    files = request.files.getlist("files")
    if not symbol or not files:
        return jsonify({"error": "Provide a stock symbol and one or more NSE/BSE XBRL XML or ZIP files."}), 400
    if basis not in ("unspecified", "standalone", "consolidated"):
        return jsonify({"error": "Basis must be unspecified, standalone or consolidated."}), 400
    imported, errors = [], []
    for file in files:
        if not file.filename:
            continue
        try:
            payload = file.read()
            parsed_list = parse_xbrl_file(file.filename, payload, symbol, basis=basis)
            for parsed in parsed_list:
                persisted = save_financial_filing(symbol, parsed)
                imported.append({"source_file": parsed["source_file"], "source_member": parsed["source_member"],
                    "facts_count": parsed["facts_count"], "mapped_facts_count": parsed["mapped_facts_count"],
                    "unmapped_facts_count": parsed.get("unmapped_facts_count", 0),
                    "periods_count": len(parsed["periods"]), "storage": "Supabase Postgres" if persisted else "in-memory",
                    "extracted": parsed})
        except Exception as exc:
            errors.append({"file": file.filename, "error": str(exc)})
    if not imported:
        return jsonify({"error": "No XBRL financial filings could be parsed.", "details": errors}), 400
    return jsonify({"status": "imported", "symbol": symbol, "imported": imported, "errors": errors,
        "storage": "Supabase Postgres" if persistence_enabled() else "in-memory only",
        "note": "Parsed facts are returned in the upload response for the separate extraction preview and retain original XBRL contexts, dimensions, units, concept names and SHA-256 source hash. Inspect filing context before comparing periods."})


@app.post("/api/reports/pdf")
def download_research_pdf():
    body = request.get_json(silent=True) or {}
    report_data = body.get("report")
    if not isinstance(report_data, dict) or not report_data.get("symbol"):
        return jsonify({"error": "Submit a completed research result to generate a PDF report."}), 400
    try:
        pdf = build_research_pdf(report_data)
        safe_symbol = "".join(ch for ch in str(report_data["symbol"]) if ch.isalnum() or ch in "._-")[:32] or "stock"
        return send_file(pdf, mimetype="application/pdf", as_attachment=True,
                         download_name=f"MarketLens_{safe_symbol}_Research_Report.pdf")
    except Exception as exc:
        app.logger.exception("PDF report generation failed")
        return jsonify({"error": f"Could not generate PDF report: {exc}"}), 500


@app.post("/api/monitor/check")
def monitor_check():
    body = request.get_json(silent=True) or {}
    symbol = (body.get("symbol") or "").strip().upper()
    if not symbol:
        return jsonify({"error": "Provide a stock symbol to monitor."}), 400
    try:
        snapshot = fetch_monitoring_snapshot(symbol)
        evidence = {
            "symbol": snapshot["symbol"], "company_name": snapshot["company_name"],
            "price_movement": snapshot["price"], "recent_news": snapshot["news"][:30],
            "news_status": snapshot["news_status"],
            "data_sources": {"price": snapshot["price_source"], "news": snapshot["news_source"]}
        }
        analysis = ask_agent(
            "Stock Monitoring & Direction Agent",
            """Assess the near-term directional bias from ONLY the supplied price indicators and recent news.
Return JSON with: outlook (one of POSITIVE, NEGATIVE, NEUTRAL, INSUFFICIENT_DATA),
direction_confidence (LOW, MEDIUM, HIGH), time_horizon (short-term, approximately 1-5 trading sessions),
summary, positive_drivers (array), negative_drivers (array), news_sentiment (POSITIVE, NEGATIVE, MIXED, NEUTRAL, UNKNOWN),
price_signal (POSITIVE, NEGATIVE, MIXED, UNKNOWN), key_news (array of objects with headline, publisher, published_at, url),
risks (array), missing_data (array), evidence_used (array).
Use a positive price signal only when momentum and moving averages support it; negative only when evidence supports it.
Do not infer causation from headlines. Separate headline tone from verified facts. Mention stale/absent data.
This is a probabilistic research view, not a price guarantee, target price or buy/sell instruction.""",
            evidence)
        return jsonify({
            "symbol": snapshot["symbol"], "company_name": snapshot["company_name"],
            "checked_at_utc": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
            "price": snapshot["price"], "news": snapshot["news"],
            "news_status": snapshot["news_status"], "analysis": analysis,
            "sources": {"price": snapshot["price_source"], "news": snapshot["news_source"]}
        })
    except Exception as exc:
        app.logger.exception("Monitoring check failed for %s", symbol)
        return jsonify({"error": str(exc)}), 502


def _email_provider():
    """Select email transport. Render deployments should explicitly choose Resend."""
    requested = (os.getenv("EMAIL_PROVIDER") or "resend").strip().lower()
    smtp_ready = all((os.getenv(k) or "").strip() for k in
                     ("SMTP_HOST", "SMTP_USERNAME", "SMTP_PASSWORD", "ALERT_EMAIL_TO"))
    resend_ready = all((os.getenv(k) or "").strip() for k in
                       ("RESEND_API_KEY", "RESEND_FROM_EMAIL", "ALERT_EMAIL_TO"))
    if requested not in ("auto", "smtp", "resend"):
        raise ValueError("EMAIL_PROVIDER must be auto, smtp, or resend.")
    if requested == "smtp":
        return "smtp"
    if requested == "resend":
        return "resend"
    if smtp_ready:
        return "smtp"
    if resend_ready:
        return "resend"
    # In auto mode, prefer HTTPS delivery. SMTP is selected only when Resend is
    # not configured and SMTP credentials are complete (useful for local setups).
    if resend_ready:
        return "resend"
    if smtp_ready:
        return "smtp"
    return "resend"


def _email_settings(provider=None):
    provider = provider or _email_provider()
    recipient = (os.getenv("ALERT_EMAIL_TO") or "").strip()
    if not recipient:
        raise ValueError("Email is not configured. Missing: ALERT_EMAIL_TO")
    if provider == "smtp":
        required = ["SMTP_HOST", "SMTP_USERNAME", "SMTP_PASSWORD"]
        missing = [k for k in required if not (os.getenv(k) or "").strip()]
        if missing:
            raise ValueError("SMTP email is not configured. Missing: " + ", ".join(missing))
        try:
            port = int(os.getenv("SMTP_PORT", "587"))
            timeout = int(os.getenv("SMTP_TIMEOUT", "20"))
        except ValueError as exc:
            raise ValueError("SMTP_PORT and SMTP_TIMEOUT must be numeric.") from exc
        if not 1 <= port <= 65535:
            raise ValueError("SMTP_PORT must be between 1 and 65535.")
        username = os.getenv("SMTP_USERNAME").strip()
        return {
            "provider": "smtp", "host": os.getenv("SMTP_HOST").strip(), "port": port,
            "username": username, "password": os.getenv("SMTP_PASSWORD").strip().replace(" ", ""),
            "sender": (os.getenv("SMTP_FROM") or username).strip(),
            "recipient": recipient, "timeout": timeout,
        }
    required = ["RESEND_API_KEY", "RESEND_FROM_EMAIL"]
    missing = [k for k in required if not (os.getenv(k) or "").strip()]
    if missing:
        raise ValueError("Resend email is not configured. Missing: " + ", ".join(missing))
    try:
        timeout = int(os.getenv("EMAIL_API_TIMEOUT", "20"))
    except ValueError as exc:
        raise ValueError("EMAIL_API_TIMEOUT must be numeric.") from exc
    if not 1 <= timeout <= 120:
        raise ValueError("EMAIL_API_TIMEOUT must be between 1 and 120 seconds.")
    return {
        "provider": "resend", "api_key": os.getenv("RESEND_API_KEY").strip(),
        "sender": os.getenv("RESEND_FROM_EMAIL").strip(), "recipient": recipient,
        "timeout": timeout,
    }


def _send_email(subject, text_body):
    """Send via configured SMTP or Resend HTTPS API."""
    cfg = _email_settings()
    if cfg["provider"] == "resend":
        response = requests.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {cfg['api_key']}",
                     "Content-Type": "application/json"},
            json={"from": cfg["sender"], "to": [cfg["recipient"]],
                  "subject": subject[:240], "text": text_body},
            timeout=cfg["timeout"],
        )
        try:
            payload = response.json()
        except ValueError:
            payload = {}
        if response.status_code not in (200, 201):
            # Keep provider diagnostics useful without reflecting credentials.
            message = payload.get("message") or payload.get("error") or response.text[:180]
            message = str(message).replace(cfg["api_key"], "[redacted]")
            raise RuntimeError(f"Resend API returned HTTP {response.status_code}: {message[:180]}")
        return {"provider": "resend", "recipient": cfg["recipient"],
                "email_id": payload.get("id")}

    message = EmailMessage()
    message["Subject"] = subject[:240]
    message["From"] = cfg["sender"]
    message["To"] = cfg["recipient"]
    message.set_content(text_body)
    context = ssl.create_default_context()
    if cfg["port"] == 465:
        with smtplib.SMTP_SSL(cfg["host"], cfg["port"], timeout=cfg["timeout"],
                              context=context) as server:
            server.ehlo()
            server.login(cfg["username"], cfg["password"])
            server.send_message(message)
    else:
        with smtplib.SMTP(cfg["host"], cfg["port"], timeout=cfg["timeout"]) as server:
            server.ehlo()
            server.starttls(context=context)
            server.ehlo()
            server.login(cfg["username"], cfg["password"])
            server.send_message(message)
    return {"provider": "smtp", "recipient": cfg["recipient"], "email_id": None}


@app.get("/api/email/status")
def email_status():
    try:
        cfg = _email_settings()
        return jsonify({"provider": cfg["provider"], "configured": True,
                        "recipient_configured": True,
                        "sender_configured": bool(cfg.get("sender")),
                        "transport": "HTTPS API (TLS/443)" if cfg["provider"] == "resend"
                                     else ("SMTP SSL" if cfg["port"] == 465 else "SMTP STARTTLS"),
                        "host": cfg.get("host"), "port": cfg.get("port")})
    except Exception as exc:
        return jsonify({"provider": os.getenv("EMAIL_PROVIDER", "auto"),
                        "configured": False, "error": str(exc)})


@app.post("/api/email/test")
def send_test_email():
    """Test the selected email provider independently of stock monitoring."""
    try:
        result = _send_email(
            "MarketLens V20 - Test email successful",
            "This is a test email from MarketLens V20.\\n\\n"
            "The configured email transport accepted this message.\\n"
            "You can now test stock-news email alerts."
        )
        app.logger.info("MarketLens test email accepted by %s", result["provider"])
        return jsonify({"status": "sent", "message": "Email provider accepted the test message.",
                        "provider": result["provider"], "recipient": result["recipient"],
                        "email_id": result.get("email_id")})
    except Exception as exc:
        app.logger.exception("MarketLens test email failed")
        secret_values = [os.getenv("SMTP_PASSWORD", ""), os.getenv("RESEND_API_KEY", "")]
        detail = str(exc)
        for secret in secret_values:
            if secret:
                detail = detail.replace(secret, "[redacted]")
        return jsonify({"error": "Test email failed: " + detail[:300],
                        "hint": "On Render Free set EMAIL_PROVIDER=resend and configure RESEND_API_KEY, "
                                "RESEND_FROM_EMAIL and ALERT_EMAIL_TO. SMTP ports are blocked."}), 502


@app.post("/api/monitor/email-alert")
def monitor_email_alert():
    body = request.get_json(silent=True) or {}
    symbol = (body.get("symbol") or "").strip().upper()
    headlines = body.get("new_headlines") or []
    analysis = body.get("analysis") or {}
    if not symbol or not isinstance(headlines, list) or not headlines:
        return jsonify({"error": "Symbol and at least one new headline are required."}), 400
    try:
        outlook = str(analysis.get("outlook") or "INSUFFICIENT_DATA").upper()
        confidence = str(analysis.get("direction_confidence") or "LOW").upper()
        lines = [
            f"New news detected for {symbol}.", "",
            f"Directional outlook: {outlook}",
            f"Confidence: {confidence}",
            f"Time horizon: {analysis.get('time_horizon', 'short-term')}", "",
            "Agent assessment:",
            str(analysis.get("summary") or "No summary available."), "",
            "Positive drivers:",
            *[f"- {x}" for x in (analysis.get("positive_drivers") or [])],
            "", "Negative drivers:",
            *[f"- {x}" for x in (analysis.get("negative_drivers") or [])],
            "", "Risks:",
            *[f"- {x}" for x in (analysis.get("risks") or [])],
            "", "New headlines:"
        ]
        for item in headlines[:20]:
            if not isinstance(item, dict):
                continue
            lines.extend([
                f"- {item.get('title', 'Untitled')}",
                f"  Publisher: {item.get('publisher', 'Unknown')}",
                f"  Published: {item.get('published_at', 'Unknown')}",
                f"  Link: {item.get('url', '')}"
            ])
        lines.extend(["", "This is an AI-generated probabilistic research assessment, not a guaranteed forecast "
                      "or personalised investment advice. Verify news and market data before acting."])
        result = _send_email(
            f"MarketLens: {len(headlines)} new news item(s) for {symbol} | Outlook: {outlook}",
            "\n".join(lines)
        )
        return jsonify({"status": "sent", "recipient": result["recipient"],
                        "email_id": result.get("email_id"), "headline_count": len(headlines)})
    except Exception as exc:
        app.logger.exception("MarketLens email alert failed for %s", symbol)
        detail = str(exc)
        for secret in [os.getenv("SMTP_PASSWORD", ""), os.getenv("RESEND_API_KEY", "")]:
            if secret:
                detail = detail.replace(secret, "[redacted]")
        detail = detail[:300]
        return jsonify({"error": "Email delivery failed: " + detail}), 502


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")))
