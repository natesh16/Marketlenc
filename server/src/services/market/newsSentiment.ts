export type SentimentLabel = 'positive' | 'negative' | 'neutral';

export interface NewsSentiment {
  label: SentimentLabel;
  tag: string;
  score: number;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}

export interface SentimentSummary {
  positive: number;
  negative: number;
  neutral: number;
  total: number;
  overall_label: SentimentLabel;
  overall_tag: string;
}

const PHRASES: Array<[string, number, string]> = [
  ['record high', 2, 'record high'],
  ['all-time high', 2, 'all-time high'],
  ['fresh high', 2, 'fresh high'],
  ['52-week high', 2, '52-week high'],
  ['rate cut', 2, 'rate cut'],
  ['repo rate cut', 2, 'repo rate cut'],
  ['inflation cools', 2, 'inflation cools'],
  ['inflation eases', 2, 'inflation eases'],
  ['cpi eases', 2, 'CPI eases'],
  ['deficit narrows', 2, 'deficit narrows'],
  ['reserves increase', 2, 'reserves increase'],
  ['reserves rise', 2, 'reserves rise'],
  ['gdp growth', 2, 'GDP growth'],
  ['profit jumps', 2, 'profit jumps'],
  ['profit rises', 2, 'profit rises'],
  ['profit surges', 2, 'profit surges'],
  ['net profit up', 2, 'net profit up'],
  ['revenue growth', 2, 'revenue growth'],
  ['margin expansion', 2, 'margin expansion'],
  ['order win', 2, 'order win'],
  ['bags order', 2, 'bags order'],
  ['wins contract', 2, 'wins contract'],
  ['fii buying', 2, 'FII buying'],
  ['dii buying', 2, 'DII buying'],
  ['fii inflow', 2, 'FII inflow'],
  ['rupee strengthens', 2, 'rupee strengthens'],
  ['rupee rises', 2, 'rupee rises'],
  ['tax relief', 2, 'tax relief'],
  ['capex boost', 2, 'capex boost'],
  ['bumper listing', 2, 'bumper listing'],
  ['listing gain', 2, 'listing gain'],
  ['record low', -2, 'record low'],
  ['52-week low', -2, '52-week low'],
  ['rate hike', -2, 'rate hike'],
  ['repo rate hike', -2, 'repo rate hike'],
  ['inflation rises', -2, 'inflation rises'],
  ['inflation surges', -2, 'inflation surges'],
  ['cpi rises', -2, 'CPI rises'],
  ['deficit widens', -2, 'deficit widens'],
  ['current account deficit', -1, 'current account deficit'],
  ['trade deficit', -1, 'trade deficit'],
  ['profit falls', -2, 'profit falls'],
  ['profit drops', -2, 'profit drops'],
  ['profit slides', -2, 'profit slides'],
  ['net loss', -2, 'net loss'],
  ['loss widens', -2, 'loss widens'],
  ['margin pressure', -2, 'margin pressure'],
  ['fii selling', -2, 'FII selling'],
  ['fii outflow', -2, 'FII outflow'],
  ['rupee falls', -2, 'rupee falls'],
  ['rupee weakens', -2, 'rupee weakens'],
  ['rupee drops', -2, 'rupee drops'],
  ['sebi ban', -2, 'SEBI ban'],
  ['sebi action', -2, 'SEBI action'],
  ['crude surges', -2, 'crude surges'],
  ['oil spikes', -2, 'oil spikes'],
  ['with correction', -1, 'correction'],
  ['market correction', -2, 'market correction'],
];

const POSITIVE_WORDS: Record<string, number> = {
  surge: 2, surges: 2, surged: 2, surging: 2,
  rally: 2, rallies: 2, rallied: 2, rallying: 2,
  soar: 2, soars: 2, soared: 2,
  jump: 2, jumps: 2, jumped: 2,
  gain: 1, gains: 1, gained: 1,
  climb: 1, climbs: 1, climbed: 1,
  rise: 1, rises: 1, rising: 1, rose: 1,
  rebound: 2, rebounds: 2, rebounded: 2,
  recover: 1, recovers: 1, recovery: 1,
  outperform: 2, outperforms: 2, bullish: 2, breakout: 2,
  positive: 1, optimism: 1, optimistic: 1,
  strong: 1, stronger: 1, robust: 1, resilient: 1,
  beat: 2, beats: 2, dividend: 1, buyback: 2, bonus: 1,
  upgrade: 2, upgrades: 2, upgraded: 2,
  inflow: 2, inflows: 2, oversubscribed: 2,
  expansion: 1, expand: 1, expands: 1,
  approval: 1, approved: 1, boost: 2, boosts: 2,
  growth: 1, record: 1, surplus: 2, upside: 2, uptick: 1,
  ease: 1, eases: 1, easing: 1,
};

const NEGATIVE_WORDS: Record<string, number> = {
  fall: -1, falls: -1, fell: -1, falling: -1,
  drop: -2, drops: -2, dropped: -2, dropping: -2,
  decline: -1, declines: -1, declined: -1,
  plunge: -2, plunges: -2, plunged: -2,
  crash: -2, crashes: -2, crashed: -2,
  slump: -2, slumps: -2, slumped: -2,
  tumble: -2, tumbles: -2, tumbled: -2,
  slide: -2, slides: -2, slid: -2,
  correction: -1, selloff: -2, bearish: -2,
  weak: -1, weaker: -1, weakness: -1,
  downside: -2, rout: -2, bleed: -2, pressure: -1,
  headwind: -1, headwinds: -1, volatility: -1, volatile: -1,
  outflow: -2, outflows: -2,
  miss: -2, misses: -2, missed: -2,
  loss: -1, losses: -1,
  downgrade: -2, downgrades: -2, downgraded: -2,
  slash: -2, slashes: -2, slashed: -2,
  default: -2, defaults: -2, fraud: -2, scam: -2,
  probe: -1, raid: -2, penalty: -2, fine: -1, fined: -2,
  layoff: -2, layoffs: -2, recall: -1,
  delay: -1, delays: -1, delayed: -1,
  halt: -2, halted: -2, suspended: -2, underperform: -2,
  tariff: -1, tariffs: -1, sanction: -2, sanctions: -2,
  war: -2, conflict: -1, slowdown: -2, recession: -2,
  concern: -1, concerns: -1, risk: -1, risks: -1,
  negative: -1, warn: -1, warns: -1, warning: -1,
  dies: -1, dead: -1,
};

const NEGATIONS = new Set(['no', 'not', 'never', 'without', 'avoids', 'avoid', 'halts', 'curbs', 'averts']);

export function analyzeHeadlineSentiment(title: string): NewsSentiment {
  let masked = (title || '').trim().toLowerCase();
  let score = 0;
  const cues: string[] = [];

  for (const [phrase, weight, cue] of PHRASES) {
    const idx = masked.indexOf(phrase);
    if (idx !== -1) {
      const prefixWords = (masked.slice(0, idx).match(/[a-z0-9-]+/g) ?? []).slice(-2);
      const negated = prefixWords.some((prev) => NEGATIONS.has(prev));
      const effective = negated ? -weight : weight;
      score += effective;
      cues.push(negated ? `not ${cue}` : cue);
      masked = masked.split(phrase).join(' ');
    }
  }

  const tokens = masked.match(/[a-z0-9-]+/g) ?? [];
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const token = tokens[idx];
    const wordScore = POSITIVE_WORDS[token] ?? NEGATIVE_WORDS[token];
    if (!wordScore) continue;
    const window = tokens.slice(Math.max(0, idx - 2), idx);
    const negated = window.some((prev) => NEGATIONS.has(prev));
    const effective = negated ? -wordScore : wordScore;
    score += effective;
    cues.push(negated ? `not ${token}` : token);
  }

  let label: SentimentLabel = 'neutral';
  let tag = 'Neutral';
  if (score >= 1) {
    label = 'positive';
    tag = 'Positive for Market';
  } else if (score <= -1) {
    label = 'negative';
    tag = 'Negative for Market';
  }

  const absScore = Math.abs(score);
  const confidence: NewsSentiment['confidence'] = absScore >= 3 ? 'high' : absScore >= 1 ? 'medium' : 'low';
  const uniqueCues = [...new Set(cues)].slice(0, 4);

  return {
    label,
    tag,
    score,
    confidence,
    reason: uniqueCues.length ? `Cues: ${uniqueCues.join(', ')}` : 'Informational headline',
  };
}

export function summarizeSentiments(items: Array<{ sentiment?: NewsSentiment }>): SentimentSummary {
  let positive = 0;
  let negative = 0;
  let neutral = 0;
  for (const item of items) {
    if (item.sentiment?.label === 'positive') positive += 1;
    else if (item.sentiment?.label === 'negative') negative += 1;
    else neutral += 1;
  }
  const overall_label: SentimentLabel = positive > negative ? 'positive' : negative > positive ? 'negative' : 'neutral';
  const overall_tag =
    overall_label === 'positive'
      ? 'Positive Bias'
      : overall_label === 'negative'
        ? 'Negative Bias'
        : 'Balanced / Neutral';
  return {
    positive,
    negative,
    neutral,
    total: items.length,
    overall_label,
    overall_tag,
  };
}
