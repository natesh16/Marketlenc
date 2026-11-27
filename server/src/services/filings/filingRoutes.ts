import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { AppError, asyncHandler } from '../../middleware/errors.js';
import { Filing } from '../../models/Filing.js';
import { logger } from '../../utils/logger.js';
import { normalizeSymbol } from '../../utils/symbols.js';
import { parseFinancialXbrl, parseShareholding } from '../pythonClient.js';
import { readExtracted, reportingPeriod } from './filingRepository.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
});
const allowed: Record<string, string[]> = {
  shareholding: ['.csv', '.xls', '.xlsx', '.xml', '.xbrl', '.zip'],
  'financial-xbrl': ['.xml', '.xbrl', '.zip'],
};

function summarize(filingType: string, extracted: unknown) {
  if (filingType === 'shareholding') {
    const data = (extracted ?? {}) as Record<string, unknown>;
    return {
      period: data.period ?? null,
      promoters_pct: data.promoters_pct ?? null,
      dii_pct: data.dii_pct ?? null,
      fii_pct: data.fii_pct ?? null,
      mutual_funds_pct: data.mutual_funds_pct ?? null,
      categories: data.categories ?? null,
      rows: Array.isArray(data.rows) ? data.rows.slice(0, 200) : null,
    };
  }
  const documents = Array.isArray(extracted) ? extracted : [extracted];
  return {
    documents: documents.map((document: any) => ({
      ticker: document?.ticker ?? null,
      source_file: document?.source_file ?? null,
      facts_count: document?.facts_count ?? null,
      mapped_facts_count: document?.mapped_facts_count ?? null,
      unmapped_facts_count: document?.unmapped_facts_count ?? null,
      periods_count: Array.isArray(document?.periods) ? document.periods.length : 0,
      parser_version: document?.parser_version ?? null,
    })),
  };
}

function collectWarnings(extracted: unknown): string[] {
  const documents = Array.isArray(extracted) ? extracted : [extracted];
  const warnings: string[] = [];
  for (const document of documents) {
    if (document && Array.isArray((document as any).warnings)) {
      warnings.push(...(document as any).warnings.map(String));
    }
    if (document && typeof (document as any).note === 'string') warnings.push(String((document as any).note));
  }
  return [...new Set(warnings)].slice(0, 20);
}

async function handleUpload(req: any, filingType: 'shareholding' | 'financial-xbrl') {
  if (!req.file) throw new AppError(400, 'file_required', 'A filing file is required');
  const symbol = normalizeSymbol(req.body.symbol);
  const originalName = path.basename(req.file.originalname);
  const extension = path.extname(originalName).toLowerCase();
  if (!allowed[filingType].includes(extension)) {
    throw new AppError(415, 'unsupported_file_type', `Unsupported file type for ${filingType}`);
  }
  const basis = ['unspecified', 'standalone', 'consolidated'].includes(String(req.body.basis))
    ? String(req.body.basis)
    : 'unspecified';

  const sha256 = createHash('sha256').update(req.file.buffer).digest('hex');
  const duplicate = await Filing.findOne({ symbol, filingType, sha256 }).lean();
  if (duplicate) return { status: 'duplicate', filing: duplicate, preview: null };

  await fs.mkdir(env.uploadRoot, { recursive: true });
  const safeName = `${Date.now()}-${randomUUID()}-${originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const storagePath = path.join(env.uploadRoot, safeName);
  await fs.writeFile(storagePath, req.file.buffer, { flag: 'wx' });

  const parseStarted = Date.now();
  try {
    const file = { buffer: req.file.buffer, originalname: originalName, mimetype: req.file.mimetype };
    const parsed =
      filingType === 'financial-xbrl'
        ? await parseFinancialXbrl(file, symbol, basis)
        : await parseShareholding(file);
    const extracted = parsed.data;
    const documents = Array.isArray(extracted) ? extracted : [extracted];
    const parserVersion =
      filingType === 'financial-xbrl'
        ? String((documents[0] as any)?.parser_version ?? 'V24-xbrl')
        : 'V24-shareholding';

    const serialized = JSON.stringify(extracted ?? null);
    const inlineLimit = env.MAX_INLINE_PARSE_MB * 1024 * 1024;
    let parseResultPath: string | null = null;
    let inlineExtracted: unknown = extracted;
    if (Buffer.byteLength(serialized) > inlineLimit) {
      parseResultPath = `${storagePath}.parsed.json`;
      await fs.writeFile(parseResultPath, serialized, { flag: 'wx' });
      inlineExtracted = null;
      logger.info('parse_result_offloaded', { symbol, filingType, bytes: Buffer.byteLength(serialized) });
    }

    const filing = await Filing.create({
      symbol,
      filingType,
      originalName,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      sha256,
      storagePath,
      status: 'parsed',
      parserVersion,
      basis: filingType === 'financial-xbrl' ? basis : undefined,
      reportingPeriod: reportingPeriod(filingType, extracted),
      extracted: inlineExtracted,
      extractedSummary: summarize(filingType, extracted),
      parseResultPath,
      parseMs: Date.now() - parseStarted,
      warnings: collectWarnings(extracted),
    });

    return {
      status: 'parsed',
      filing: {
        id: String(filing._id),
        symbol,
        filingType,
        originalName,
        sizeBytes: req.file.size,
        sha256,
        parserVersion,
        basis: filing.basis,
        reportingPeriod: filing.reportingPeriod,
        createdAt: filing.createdAt,
        parseMs: filing.parseMs,
      },
      preview: extracted,
      warnings: filing.warnings,
    };
  } catch (error) {
    await fs.unlink(storagePath).catch(() => undefined);
    if (error instanceof AppError) throw error;
    throw new AppError(422, 'parse_failed', error instanceof Error ? error.message : 'Filing extraction failed');
  }
}

router.post(
  '/shareholding',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const result = await handleUpload(req, 'shareholding');
    res.status(result.status === 'duplicate' ? 200 : 201).json(result);
  }),
);

router.post(
  '/financial-xbrl',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const result = await handleUpload(req, 'financial-xbrl');
    res.status(result.status === 'duplicate' ? 200 : 201).json(result);
  }),
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (typeof req.query.symbol === 'string' && req.query.symbol.trim()) {
      filter.symbol = normalizeSymbol(req.query.symbol);
    }
    if (typeof req.query.type === 'string' && ['shareholding', 'financial-xbrl'].includes(req.query.type)) {
      filter.filingType = req.query.type;
    }
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
    const rows = await Filing.find(filter)
      .select('-storagePath -extracted -parseResultPath')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    res.json({ filings: rows });
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const filing = await Filing.findById(req.params.id).select('-storagePath').lean();
    if (!filing) throw new AppError(404, 'filing_not_found', 'Filing not found');
    const extracted = await readExtracted(filing as never);
    res.json({ filing: { ...filing, extracted } });
  }),
);

router.get(
  '/:id/facts',
  asyncHandler(async (req, res) => {
    const filing = await Filing.findById(req.params.id).select('-storagePath').lean();
    if (!filing) throw new AppError(404, 'filing_not_found', 'Filing not found');
    if (filing.filingType !== 'financial-xbrl') {
      throw new AppError(400, 'not_xbrl', 'Facts pagination is only available for financial XBRL filings');
    }
    const group = ['mapped', 'unmapped', 'all'].includes(String(req.query.group)) ? String(req.query.group) : 'all';
    const limit = Math.min(500, Math.max(1, Number(req.query.limit ?? 100)));
    const offset = Math.max(0, Number(req.query.offset ?? 0));
    const extracted = await readExtracted(filing as never);
    const documents = Array.isArray(extracted) ? extracted : [extracted];
    const rows: Array<Record<string, unknown>> = [];
    for (const document of documents as Array<Record<string, any>>) {
      for (const period of document.periods ?? []) {
        if (group !== 'unmapped') {
          for (const [metric, value] of Object.entries(period.metrics ?? {})) {
            const metricValue = (value ?? {}) as Record<string, unknown>;
            rows.push({
              filingId: String(filing._id),
              sourceFile: document.source_file ?? filing.originalName,
              periodEnd: period.period_end ?? null,
              periodType: period.period_type ?? null,
              contextId: period.context_id ?? null,
              basis: filing.basis ?? 'unspecified',
              mapped: true,
              metric,
              concept: metricValue.concept ?? null,
              value: metricValue.value ?? null,
              unit: metricValue.unit ?? null,
              dimensions: period.dimensions ?? [],
            });
          }
        }
        if (group !== 'mapped') {
          for (const fact of period.unmapped_facts ?? []) {
            rows.push({
              filingId: String(filing._id),
              sourceFile: document.source_file ?? filing.originalName,
              periodEnd: period.period_end ?? null,
              periodType: period.period_type ?? null,
              contextId: period.context_id ?? fact.context_id ?? null,
              basis: filing.basis ?? 'unspecified',
              mapped: false,
              ...fact,
            });
          }
        }
      }
    }
    res.json({ total: rows.length, offset, limit, group, rows: rows.slice(offset, offset + limit) });
  }),
);

router.get(
  '/:id/original',
  asyncHandler(async (req, res) => {
    const filing = await Filing.findById(req.params.id)
      .select('originalName mimeType storagePath')
      .lean();
    if (!filing) throw new AppError(404, 'filing_not_found', 'Filing not found');
    const absolute = path.resolve(filing.storagePath);
    await fs.access(absolute);
    res.setHeader('Content-Type', filing.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filing.originalName)}`);
    res.sendFile(absolute);
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(400, 'invalid_identifier', 'Invalid filing id');
    }
    const filing = await Filing.findByIdAndDelete(req.params.id).lean();
    if (!filing) throw new AppError(404, 'filing_not_found', 'Filing not found');
    await fs.unlink(filing.storagePath).catch(() => undefined);
    if (filing.parseResultPath) await fs.unlink(filing.parseResultPath).catch(() => undefined);
    res.json({ deleted: true, id: req.params.id });
  }),
);

export default router;
