const form=document.getElementById("search"), loading=document.getElementById("loading"), result=document.getElementById("result"), error=document.getElementById("error");
let latestResearchResult=null;
const esc=s=>String(s??"N/A").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function list(a){return `<ul>${(a||[]).map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`}
function card(title,obj){return `<section class="card"><h2>${esc(title)}</h2><p>${esc(obj?.summary||"Analysis unavailable")}</p><div class="columns"><div><b>Positives</b>${list(obj?.positives)}</div><div><b>Concerns</b>${list(obj?.concerns)}</div></div><small>Confidence: ${esc(obj?.confidence)} · Provider: ${esc(obj?.provider)}</small></section>`}
function val(v){return v==null?"Not available":(typeof v==="number"?v.toLocaleString("en-IN",{maximumFractionDigits:2}):esc(v))}
function metric(k,v){return `<div class="metric"><small>${esc(k)}</small><b>${val(v)}</b></div>`}
function table(headers, rows){return `<div class="table-wrap"><table><thead><tr>${headers.map(x=>`<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${val(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`}

function previewTable(headers, rows){
 if(!rows?.length)return '<p class="preview-empty">No extracted rows were available for this preview.</p>';
 return table(headers,rows);
}
function renderShareholdingPreview(items, symbol){
 const host=document.getElementById("shareholdingPreview"); if(!host)return;
 host.innerHTML=`<section class="preview-card"><h4>Extracted shareholding data · ${esc(symbol)}</h4>${items.map(item=>{
  const x=item, cats=x.categories||{};
  const categoryRows=Object.entries(cats).map(([key,v])=>[v.label||key,v.percentage==null?"Not available":`${val(v.percentage)}%`,v.shares==null?"Not available":val(v.shares),v.context_id||""]);
  const rows=categoryRows.length?categoryRows:(x.rows||[]).map(r=>[r.category||r.label||r.name||"Unlabelled",r.percentage==null?"Not available":`${val(r.percentage)}%`,r.shares==null?"Not available":val(r.shares),r.context||""]);
  const summary=[['Promoter (explicit)',x.promoters_pct],['DII / domestic institutions',x.dii_pct],['FPI Category I',x.fpi_category_i_pct],['FPI Category II',x.fpi_category_ii_pct],['FPI total',x.fii_pct],['Foreign institutions incl. FDI',x.foreign_institutions_including_fdi_pct],['FDI (separate)',x.foreign_direct_investment_pct],['Mutual funds / UTI',x.mutual_funds_pct],['Insurance companies',x.insurance_companies_pct]];
  return `<div class="preview-card"><div class="preview-meta"><b>${esc(x.source_file||"Uploaded file")}</b><span>Company: ${esc(x.company_name||x.symbol||symbol)}</span><span>ISIN: ${esc(x.isin||"Not found")}</span><span>Reporting date: ${esc(x.report_date||x.period||"Not found")}</span></div><div class="preview-badges"><span class="preview-badge">Parsed</span><span class="preview-badge">${rows.length} extracted categories</span><span class="preview-badge">${esc(x.source||"Exchange filing")}</span></div><h4>Key extracted holdings</h4>${previewTable(["Metric","Holding"],summary.map(r=>[r[0],r[1]==null?"Not available":`${val(r[1])}%`]))}<details open><summary>View detailed extracted categories and share counts</summary>${previewTable(["Shareholder category","Holding %","Shares","Source context"],rows)}</details><p class="preview-empty">${esc(x.note||"")}</p></div>`;
 }).join("")}<p class="preview-empty">This is the parsed filing data returned by the server. Run research for the same symbol to include it in the AI analysis.</p></section>`;
}
function renderFinancialPreview(items, symbol){
 const host=document.getElementById("financialPreview"); if(!host)return;
 host.innerHTML=`<section class="preview-card"><h4>Extracted financial XBRL data · ${esc(symbol)}</h4>${items.map(item=>{
  const x=item.extracted||{}, periods=x.periods||[];
  const metricRows=[], unmappedRows=[];
  for(const period of periods){
   for(const [metricName,fact] of Object.entries(period.metrics||{}))metricRows.push([period.period_end||"Unknown",period.period_type||"Unknown",period.context_id||"",(period.dimensions||[]).map(d=>(d.dimension||"")+":"+(d.member||"")).join("; ")||"No dimensions",metricName,fact.value,fact.unit||"",fact.concept||""]);
   for(const fact of period.unmapped_facts||[])unmappedRows.push([period.period_end||"Unknown",period.context_id||"",fact.concept,fact.value,fact.unit||""]);
  }
  return `<div class="preview-card"><div class="preview-meta"><b>${esc(item.source_file||x.source_file||"Uploaded XBRL")}</b><span>ZIP/XML member: ${esc(item.source_member||x.source_member||"—")}</span><span>Requested basis: ${esc(x.basis_requested||"unspecified")}</span><span>SHA-256: ${esc((x.source_hash_sha256||"").slice(0,20))}${x.source_hash_sha256?"…":"Not available"}</span></div><div class="preview-badges"><span class="preview-badge">${val(item.facts_count)} numeric facts</span><span class="preview-badge">${val(item.mapped_facts_count)} mapped</span><span class="preview-badge">${val(item.unmapped_facts_count)} unmapped</span><span class="preview-badge">${periods.length} contexts</span><span class="preview-badge">${esc(item.storage||"in-memory")}</span></div><h4>Mapped financial facts</h4>${previewTable(["Period end","Period type","Context ID","Dimensions","Normalized metric","Value","Unit","Original concept"],metricRows.slice(0,500))}<details><summary>View unmapped taxonomy facts (${unmappedRows.length})</summary>${previewTable(["Period end","Context ID","Original concept","Value","Unit"],unmappedRows.slice(0,500))}</details><details><summary>View filing context metadata</summary><pre>${esc(JSON.stringify(periods.map(p=>({period_end:p.period_end,period_start:p.period_start,period_type:p.period_type,context_id:p.context_id,dimensions:p.dimensions})),null,2))}</pre></details><p class="preview-empty">${esc(x.verification_note||"")}</p></div>`;
 }).join("")}<p class="preview-empty">Mapped and unmapped facts are shown separately. Contexts and dimensions are preserved; do not compare facts across different contexts or reporting bases without validation.</p></section>`;
}

const uploadBtn=document.getElementById("uploadShareholding");
if(uploadBtn){uploadBtn.addEventListener("click",async()=>{
 const files=document.getElementById("shareholdingFiles").files;
 const symbol=document.getElementById("symbol").value.trim();
 const status=document.getElementById("uploadStatus");
 if(!symbol||!files.length){status.textContent="Enter the stock symbol and select at least one NSE/BSE shareholding file.";return;}
 const fd=new FormData();fd.append("symbol",symbol);for(const f of files)fd.append("files",f);
 status.textContent="Importing and extracting shareholding facts…";uploadBtn.disabled=true;
 try{const res=await fetch("/api/shareholding/upload",{method:"POST",body:fd});const data=await res.json();if(!res.ok)throw new Error(data.error||"Import failed");status.textContent=`Imported ${data.imported.length} file(s). Storage: ${data.storage}. ${data.note}`;renderShareholdingPreview(data.imported,symbol);if(data.errors?.length)status.textContent+=` Errors: ${data.errors.map(x=>x.file+": "+x.error).join(" | ")}`;}
 catch(err){status.textContent=err.message;}finally{uploadBtn.disabled=false;}
});}

const financialBtn=document.getElementById("uploadFinancial");
if(financialBtn){financialBtn.addEventListener("click",async()=>{
 const files=document.getElementById("financialFiles").files;
 const symbol=document.getElementById("symbol").value.trim();
 const status=document.getElementById("financialStatus");
 if(!symbol||!files.length){status.textContent="Enter the stock symbol and select at least one XBRL XML/ZIP file.";return;}
 const fd=new FormData();fd.append("symbol",symbol);fd.append("basis",document.getElementById("financialBasis").value);
 for(const f of files)fd.append("files",f);
 status.textContent="Parsing XBRL facts, contexts and dimensions…";financialBtn.disabled=true;
 try{const res=await fetch("/api/financial-filings/upload",{method:"POST",body:fd});const data=await res.json();if(!res.ok)throw new Error(data.error||"XBRL import failed");
 const totalFacts=data.imported.reduce((n,x)=>n+(x.facts_count||0),0), mapped=data.imported.reduce((n,x)=>n+(x.mapped_facts_count||0),0);
 status.textContent=`Imported ${data.imported.length} XBRL instance(s): ${totalFacts} numeric facts, ${mapped} mapped. Storage: ${data.storage||"see each filing"}.`;
 renderFinancialPreview(data.imported,symbol);
 if(data.errors?.length)status.textContent+=` Errors: ${data.errors.map(x=>x.file+": "+x.error).join(" | ")}`;
 }catch(err){status.textContent=err.message;}finally{financialBtn.disabled=false;}
});}

form.addEventListener("submit",async e=>{e.preventDefault();result.innerHTML="";error.textContent="";loading.hidden=false;
try{
 const r=await fetch("/api/research",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({symbol:document.getElementById("symbol").value})});
 const d=await r.json();if(!r.ok)throw new Error(d.error||"Research failed");latestResearchResult=d;
 const f=d.fundamentals,m=d.market,t=d.technicals,a=d.agents,s=d.shareholding||{}, pnl=f.three_year_pnl||[], qr=f.quarterly_results||[], div=f.dividends||{};
 const pnlRows=pnl.map(x=>[x.period,x.revenue,x.cost_of_revenue,x.gross_profit,x.operating_income_ebit,x.interest_expense,x.profit_before_tax,x.tax_expense,x.net_income,x.basic_eps_reported,x.diluted_eps_reported]);
 const holderRows=[["Promoter holding (explicit filing value)",s.promoters_pct],["DII — domestic institutions",s.dii_pct],["FPI Category I",s.fpi_category_i_pct],["FPI Category II",s.fpi_category_ii_pct],["FII / FPI total (Category I + II)",s.fii_pct],["Foreign institutions including FDI",s.foreign_institutions_including_fdi_pct],["FDI (separate from FPI)",s.foreign_direct_investment_pct],["Mutual funds / UTI",s.mutual_funds_pct],["Insurance companies",s.insurance_companies_pct]];
 const epsRows=[["Basic EPS",f.basic_eps,f.basic_eps_reported,f.basic_eps_calculated],["Diluted EPS",f.diluted_eps,f.diluted_eps_reported,f.diluted_eps_calculated]];
 const qRows=qr.map(x=>[x.period,x.revenue,x.gross_profit,x.operating_income_ebit,x.interest_expense,x.profit_before_tax,x.tax_expense,x.net_income,x.basic_eps,x.diluted_eps,x.operating_cash_flow]);
 const dividendRows=(div.annual_calendar_totals||[]).map(x=>[x.year,x.amount_per_share]);
 const eventRows=(div.events||[]).map(x=>[x.date,x.amount_per_share]);
 const holderChange=s.quarterly_change_pp||{};
 result.innerHTML=`<section class="summary"><p class="eyebrow">${esc(d.symbol)} · COMPANY RESEARCH</p><h2>${esc(d.company.name)}</h2><p>${esc(d.company.sector)} · ${esc(d.company.industry)}</p><p><b>Stock type:</b> ${esc(d.company.stock_type)}<br><small>${esc(d.company.stock_type_basis)}</small></p></section>
 <h2>Market & valuation snapshot</h2><div class="metrics">
 ${metric("Last price",m.price)}${metric("Day change %",m.change_pct)}${metric("Market cap (INR)",d.company.market_cap)}
 ${metric("Stock P/E",f.pe)}${metric("Exact industry P/E",f.industry_pe)}${metric("NSE sector-index P/E",f.sector_index_pe)}${metric("ROE %",f.roe_pct)}${metric("ROCE %",f.roce_pct)}
 ${metric("Debt / Equity",f.debt_to_equity)}${metric("Total debt",f.debt)}${metric("Net debt",f.net_debt)}
 ${metric("Short-term debt",f.short_term_debt)}${metric("Long-term debt",f.long_term_debt)}${metric("Interest expense",f.interest_expense)}
 ${metric("Basic EPS",f.basic_eps)}${metric("Diluted EPS",f.diluted_eps)}${metric("Dividend yield (TTM) %",div.trailing_12m_yield_pct)}${metric("Dividend / share (TTM)",div.trailing_12m_per_share)}${metric("RSI 14",t.rsi14)}</div>
 <section class="card"><h2>Sector & company classification</h2><p><b>Sector:</b> ${esc(d.company.sector)} · <b>Industry:</b> ${esc(d.company.industry)}</p><p><b>Market capitalisation:</b> ${val(d.company.market_cap)} ${esc(d.company.market_cap_currency)}</p><p><b>AMFI stock category:</b> ${esc(d.company.stock_type)}</p><small>${esc(d.company.stock_type_basis)}</small></section>
 <section class="card"><h2>Three-year Profit & Loss</h2>${table(["Financial year","Revenue","Cost of revenue","Gross profit","Operating income / EBIT","Interest expense","PBT","Tax","Net income","Basic EPS (reported)","Diluted EPS (reported)"],pnlRows)}</section>
 <section class="card"><h2>Quarterly financial performance</h2><p>Up to the latest 12 quarterly periods returned by the market-data provider. Figures can be incomplete; cross-check the exchange filing.</p>${table(["Quarter ended","Revenue","Gross profit","EBIT","Interest","PBT","Tax","Net income","Basic EPS","Diluted EPS","Operating cash flow"],qRows)}</section>
 <section class="card"><h2>Dividend history & income profile</h2><div class="metrics">${metric("Trailing 12-month dividend / share",div.trailing_12m_per_share)}${metric("Trailing 12-month dividend yield %",div.trailing_12m_yield_pct)}</div><h3>Annual calendar-year dividends per share</h3>${table(["Calendar year","Dividend / share"],dividendRows)}<h3>Recent dividend events</h3>${table(["Event date","Amount / share"],eventRows)}<small>${esc(div.source||"Dividend source unavailable")} · Calendar-year totals are not financial-year totals. Confirm ex-date, record date and amount from exchange corporate-action filings.</small></section>
 <section class="card"><h2>EPS calculation & reported values</h2><p>Basic EPS = (Net Income − Preferred Dividends) / Weighted Average Common Shares Outstanding.</p><p>Diluted EPS = (Net Income − Preferred Dividends) / (Weighted Average Shares + Dilutive Securities). The provider's diluted weighted-average shares are used when available.</p>${table(["Metric","Selected EPS","Reported EPS","Calculated EPS"],epsRows)}<small>Inputs: ${esc(JSON.stringify(f.eps_inputs||{}))}</small></section>
 <section class="card"><h2>Shareholding pattern</h2>${table(["Holder category","Percentage"],holderRows)}<p>Where you import an official exchange filing, promoter, FII and DII values are extracted from the filing categories. DII/FII are not inferred from total institutional ownership. Check the source rows below against the original filing.</p><h3>Quarterly official filing history</h3>${table(["Period","Promoter %","DII %","FII %","Mutual funds %"],(s.history||[]).map(x=>[x.period,x.promoters_pct,x.dii_pct,x.fii_pct,x.mutual_funds_pct]))}<h3>Latest quarter-on-quarter movement (percentage points)</h3><p>${esc(s.trend_periods?.previous||"Previous filing unavailable")} → ${esc(s.trend_periods?.latest||"Latest filing unavailable")}</p>${table(["Category","Change (pp)"],[["Promoter",holderChange.promoters_pct],["DII",holderChange.dii_pct],["FII",holderChange.fii_pct],["Mutual funds",holderChange.mutual_funds_pct]])}<small>${esc(s.source||"Yahoo Finance / uploaded filing")} · ${esc(s.official_filing?.report_date||"")}</small><h3>Official filing category breakdown</h3>${table(["Category","Holding %","Shares"],Object.values(s.categories||{}).map(x=>[x.label,x.percentage,x.shares]))}<p>${esc(s.official_filing?.note||"Upload an official filing to populate exchange-reported shareholding details.")}</p><h3>Major holders</h3>${list((s.major_holders||[]).map(x=>JSON.stringify(x)))}<h3>Institutional holders</h3>${list((s.institutional_holders||[]).slice(0,10).map(x=>JSON.stringify(x)))}<h3>Mutual fund holders</h3>${list((s.mutual_fund_holders||[]).slice(0,10).map(x=>JSON.stringify(x)))}</section>
 <section class="card"><h2>Debt, liabilities & expenses</h2>${table(["Metric","Value"],[["Total debt",f.debt],["Short-term debt",f.short_term_debt],["Long-term debt",f.long_term_debt],["Cash & equivalents",f.cash_and_equivalents],["Net debt",f.net_debt],["Total assets",f.total_assets],["Current liabilities",f.current_liabilities],["Shareholders' equity",f.equity],["Interest expense",f.interest_expense],["Operating cash flow",f.operating_cash_flow],["Free cash flow",f.free_cash_flow]])}</section>
 ${card("Chief Research Summary",a.synthesis)}${card("Fundamental & Shareholding Agent",a.fundamental)}${card("Technical Agent",a.technical)}${card("News & Sentiment Agent",a.news)}${card("Risk Agent",a.risk)}
 <section class="card"><h2>News headlines</h2>${list((d.news||[]).map(n=>n.title))}<h3>Free data-source coverage</h3>${table(["Source","Data coverage","Cost","Status","Website"],(d.source_registry||[]).map(x=>[x.name,x.category,x.cost,x.status, x.url]))}<p>Optional provider raw evidence is supplied separately to the Fundamental Agent and is not silently merged with other financial statement series.</p><details><summary>View optional provider response details</summary><pre>${esc(JSON.stringify(d.provider_evidence||{},null,2))}</pre></details><h3>Official NSE/BSE XBRL financial filings</h3>${(()=>{const filings=d.official_financial_filings||[];if(!filings.length)return "<p>No official XBRL filings uploaded for this symbol yet.</p>";const rows=[];for(const filing of filings){for(const period of (filing.periods||[])){const metrics=period.metrics||{};for(const [key,item] of Object.entries(metrics)){rows.push([filing.source_file,period.period_end,period.period_type,period.context_id,period.dimensions?.map(x=>(x.dimension||"")+":"+(x.member||"")).join("; ")||"No dimensions",key,item.value,item.unit,item.concept]);}}}return "<p>"+filings.length+" filing instance(s) · "+filings.reduce((n,x)=>n+(x.facts_count||0),0)+" numeric facts. Contexts are deliberately kept separate; do not compare unlike dimensions or bases.</p>"+table(["Source file","Period end","Period type","Context ID","Dimensions","Mapped metric","Value","Unit","Original concept"],rows.slice(0,500))+"<small>Source SHA-256: "+esc(filings.map(x=>x.source_hash_sha256).join(" · "))+"</small>";})()}<h3>Official Indian data source status</h3><p>AMFI: ${esc(d.official_sources?.amfi_classification?.status)} · Category: ${esc(d.official_sources?.amfi_classification?.category)} · Rank: ${val(d.official_sources?.amfi_classification?.rank)}</p><p>NSE sector benchmark: ${esc(d.official_sources?.sector_pe_benchmark?.status)} · Index: ${esc(d.official_sources?.sector_pe_benchmark?.index_name)}</p><p><a href="${esc(d.official_sources?.nse_financial_results_reference)}" target="_blank" rel="noopener">NSE financial results filings</a> · <a href="${esc(d.official_sources?.nse_corporate_actions_reference)}" target="_blank" rel="noopener">NSE corporate actions / dividends</a></p><p><a href="${esc(d.official_sources?.amfi_classification?.source||"https://www.amfiindia.com/otherdata/categorisation-of-stocks")}" target="_blank" rel="noopener">AMFI classification source</a> · <a href="${esc(d.official_sources?.nse_shareholding_reference)}" target="_blank" rel="noopener">NSE shareholding filings</a></p><h3>Data quality / limitations</h3>${list(d.data_quality.known_gaps)}<small>Source: ${esc(d.data_quality.primary_market_source)} · ${esc(d.disclaimer)}</small></section>`;
result.insertAdjacentHTML("afterbegin",`<section class="card report-downloads"><h2>Download this research report</h2><p>Save the generated analysis for offline review or further spreadsheet work.</p><button type="button" id="downloadPdf">Download PDF report</button> <button type="button" id="downloadCsv" class="secondary">Download CSV data</button></section>`);
 const pdfButton=document.getElementById("downloadPdf");
 pdfButton.addEventListener("click",async()=>{pdfButton.disabled=true;pdfButton.textContent="Preparing PDF…";try{
 const response=await fetch("/api/reports/pdf",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({report:latestResearchResult})});
 if(!response.ok){const err=await response.json();throw new Error(err.error||"PDF generation failed");}
 const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download=`MarketLens_${latestResearchResult.symbol}_Research_Report.pdf`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
 }catch(err){error.textContent=err.message;}finally{pdfButton.disabled=false;pdfButton.textContent="Download PDF report";}});
 document.getElementById("downloadCsv").addEventListener("click",()=>{const d=latestResearchResult;
 const rows=[["Section","Metric","Period","Value","Source / Notes"]];
 const add=(section,metric,period,value,note="")=>rows.push([section,metric,period??"",value??"Not available",note]);
 const f=d.fundamentals||{},m=d.market||{},s=d.shareholding||{},t=d.technicals||{},a=d.agents||{};
 for(const [k,v] of Object.entries(m))if(typeof v!=="object")add("Market",k,"",v);
 for(const [k,v] of Object.entries(f))if(typeof v!=="object")add("Fundamentals",k,"",v);
 for(const x of f.three_year_pnl||[])for(const [k,v] of Object.entries(x))add("Annual P&L",k,x.period,v);
 for(const x of f.quarterly_results||[])for(const [k,v] of Object.entries(x))add("Quarterly results",k,x.period,v);
 for(const x of (f.dividends||{}).events||[])add("Dividend","amount_per_share",x.date,x.amount_per_share);
 for(const [k,v] of Object.entries(s))if(typeof v!=="object")add("Shareholding",k,"",v,s.source||"");
 for(const x of s.history||[])for(const [k,v] of Object.entries(x))add("Shareholding history",k,x.period,v);
 for(const [k,v] of Object.entries(t))if(typeof v!=="object")add("Technical",k,"",v);
 for(const [agent,obj] of Object.entries(a))add("AI analysis",agent,"",obj?.summary||"Analysis unavailable",obj?.confidence||"");
 for(const filing of d.official_financial_filings||[])for(const period of filing.periods||[])for(const [k,v] of Object.entries(period.metrics||{}))add("Official XBRL",k,period.period_end,v.value,`${filing.source_file} | ${period.context_id} | ${v.unit||""} | ${v.concept||""}`);
 const csv="\uFEFF"+rows.map(row=>row.map(v=>`"${String(v??"").replace(/"/g,'""')}"`).join(",")).join("\r\n");
 const blob=new Blob([csv],{type:"text/csv;charset=utf-8;"}),url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download=`MarketLens_${d.symbol}_Research_Data.csv`;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
 });
}catch(e){error.textContent=e.message}finally{loading.hidden=true}});


// Stock monitoring mode: browser-persisted watchlist with scheduled refresh while the dashboard is open.
(()=>{
 const listEl=document.getElementById("monitorList");
 if(!listEl)return;
 const input=document.getElementById("monitorSymbol"), status=document.getElementById("monitorStatus");
 const addBtn=document.getElementById("addMonitor"), checkBtn=document.getElementById("checkAllMonitors");
 const testEmailBtn=document.getElementById("testEmailBtn");
 const STORAGE_KEY="marketlens_monitor_watchlist_v1";
 let watchlist=[];
 try{watchlist=JSON.parse(localStorage.getItem(STORAGE_KEY)||"[]");if(!Array.isArray(watchlist))watchlist=[];}catch(_){watchlist=[];}
 const save=()=>localStorage.setItem(STORAGE_KEY,JSON.stringify(watchlist));
 const safe=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const outlookClass=v=>String(v||"").toLowerCase()==="positive"?"positive":String(v||"").toLowerCase()==="negative"?"negative":"neutral";
 function render(){
   if(!watchlist.length){listEl.innerHTML="<p>No stocks are being monitored yet.</p>";return;}
   listEl.innerHTML=watchlist.map((x,i)=>{
     const a=x.latest?.analysis||{},p=x.latest?.price||{};
     return `<article class="monitor-item"><header><div><b>${safe(x.symbol)}</b> <span class="monitor-outlook ${outlookClass(a.outlook)}">${safe(a.outlook||"WAITING FOR FIRST CHECK")}</span></div><button class="secondary" data-remove="${i}">Remove</button></header>
     <div class="monitor-meta">Last price: ${p.last==null?"Not available":safe(p.last)} · Daily: ${p.daily_change_pct==null?"N/A":safe(p.daily_change_pct)+"%"} · 5-day: ${p.five_day_change_pct==null?"N/A":safe(p.five_day_change_pct)+"%"} · RSI: ${p.rsi14==null?"N/A":safe(p.rsi14)}<br>
     AI confidence: ${safe(a.direction_confidence||"N/A")} · News sentiment: ${safe(a.news_sentiment||"N/A")} · Last checked: ${safe(x.latest?.checked_at_utc||"Not checked")}</div>
     <p>${safe(x.error||a.summary||"Waiting for monitoring analysis.")}</p><small>${safe(x.alertStatus||"Email alert status unavailable.")}</small>
     <details><summary>Recent news, drivers and risks</summary>
     <b>Positive drivers</b><ul>${(a.positive_drivers||[]).map(v=>"<li>"+safe(v)+"</li>").join("")}</ul>
     <b>Negative drivers</b><ul>${(a.negative_drivers||[]).map(v=>"<li>"+safe(v)+"</li>").join("")}</ul>
     <b>Risks</b><ul>${(a.risks||[]).map(v=>"<li>"+safe(v)+"</li>").join("")}</ul>
     <b>Recent headlines</b><ul>${(x.latest?.news||[]).slice(0,15).map(n=>`<li><a href="${safe(n.url)}" target="_blank" rel="noopener">${safe(n.title)}</a> · ${safe(n.publisher)} · ${safe(n.published_at)}</li>`).join("")}</ul>
     <small>Sources: ${safe(x.latest?.sources?.price)} · ${safe(x.latest?.sources?.news)}</small></details></article>`;
   }).join("");
   listEl.querySelectorAll("[data-remove]").forEach(btn=>btn.addEventListener("click",()=>{
     watchlist.splice(Number(btn.dataset.remove),1);save();render();
   }));
 }
 async function checkOne(item){
   try{
     const r=await fetch("/api/monitor/check",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({symbol:item.symbol})});
     const d=await r.json();if(!r.ok)throw new Error(d.error||"Monitoring check failed");
     const headlines=d.news||[];
     const key=n=>String(n.url||n.title||"").trim();
     const current=new Set(headlines.map(key));
     if(Array.isArray(item.seenNewsKeys)){
       const fresh=headlines.filter(n=>!item.seenNewsKeys.includes(key(n)));
       if(fresh.length){
         try{
           const mail=await fetch("/api/monitor/email-alert",{method:"POST",headers:{"Content-Type":"application/json"},
             body:JSON.stringify({symbol:item.symbol,new_headlines:fresh,analysis:d.analysis||{}})});
           const mailData=await mail.json();
           item.alertStatus=mail.ok?`Email sent for ${fresh.length} new headline(s).`:`New news found; email not sent: ${mailData.error||"check SMTP settings"}`;
         }catch(mailErr){item.alertStatus="New news found; email delivery failed: "+mailErr.message;}
       }else{item.alertStatus=item.alertStatus||"No new headlines detected.";}
     }else{
       item.alertStatus="Initial news baseline saved; email alerts start when newer headlines appear.";
     }
     item.seenNewsKeys=Array.from(current).slice(0,300);
     item.latest=d;item.error=null;save();render();
   }catch(e){item.error=e.message;save();render();}
 }
 async function checkAll(){
   if(!watchlist.length){status.textContent="Add at least one stock to monitoring.";return;}
   checkBtn.disabled=true;status.textContent="Monitoring agents are fetching current price data and recent news…";
   for(const item of watchlist)await checkOne(item);
   status.textContent="Last monitoring cycle completed. Automatic refresh runs every 15 minutes while this dashboard remains open.";
   checkBtn.disabled=false;
 }
 addBtn.addEventListener("click",()=>{
   let symbol=input.value.trim().toUpperCase();if(!symbol)return;
   if(!symbol.endsWith(".NS")&&!symbol.endsWith(".BO"))symbol+=".NS";
   if(!/^[A-Z0-9&._-]{1,32}$/.test(symbol)){status.textContent="Please enter a valid NSE/BSE ticker.";return;}
   if(watchlist.some(x=>x.symbol===symbol)){status.textContent=symbol+" is already in your monitoring list.";return;}
   watchlist.push({symbol});save();input.value="";render();checkAll();
 });
 input.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();addBtn.click();}});
 checkBtn.addEventListener("click",checkAll);
 if(testEmailBtn){
   testEmailBtn.addEventListener("click",async()=>{
     testEmailBtn.disabled=true;
     status.textContent="Checking configured email provider and sending a test email…";
     try{
       const response=await fetch("/api/email/test",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({})});
       const data=await response.json();
       if(!response.ok)throw new Error(data.error||data.hint||"Test email failed");
       status.textContent=`Test email accepted by ${data.provider} for ${data.recipient}. Check Inbox and Spam.`;
     }catch(err){
       status.textContent=err.message;
     }finally{
       testEmailBtn.disabled=false;
     }
   });
 }
 render();
 if(watchlist.length){checkAll();}
 setInterval(()=>{if(!document.hidden&&watchlist.length)checkAll();},15*60*1000);
})();
