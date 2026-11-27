import fs from 'node:fs/promises';
import type { FilingDocument } from '../../models/Filing.js';

type LooseFiling = FilingDocument & { parseResultPath?: string | null; extracted?: unknown };

/** Rehydrate a parse result that was too large to store inline in MongoDB. */
export async function readExtracted(filing: LooseFiling): Promise<unknown> {
  if (filing.parseResultPath) {
    const raw = await fs.readFile(filing.parseResultPath, 'utf8');
    return JSON.parse(raw);
  }
  return filing.extracted;
}

export function reportingPeriod(filingType: string, extracted: unknown): string | null {
  const value = extracted as Record<string, unknown> | Array<Record<string, unknown>> | null;
  if (!value) return null;
  if (filingType === 'shareholding') {
    const period = (value as Record<string, unknown>).period;
    return period ? String(period) : null;
  }
  const documents = Array.isArray(value) ? value : [value];
  const periods = documents.flatMap((document) =>
    Array.isArray(document.periods) ? (document.periods as Array<Record<string, unknown>>) : [],
  );
  const ends = periods
    .map((period) => String(period.period_end ?? period.instant ?? ''))
    .filter(Boolean)
    .sort();
  return ends.length ? ends[ends.length - 1] : null;
}
