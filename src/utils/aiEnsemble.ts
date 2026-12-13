import type {
  AIAnalysisResult,
  EnsembleModelVote,
  ForecastPoint,
  FundamentalAnalysisResult,
  FundamentalEnsembleVote,
  QuantProbabilityMetrics,
  SymbolCode,
  TechnicalSnapshot,
  Timeframe,
} from '../types/trading.js';
import { roundPrice } from './marketFormat.js';

export interface TechnicalLlmCandidate {
  modelId: string;
  modelLabel: string;
  role: string;
  weight: number;
  signal: 'BUY' | 'SELL' | 'HOLD';
  confidence: number;
  trendDirection: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
  summary: string;
  technicalReasoning: string[];
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  riskRewardRatio: string;
  invalidationLevel: number;
  predictedTrajectory: ForecastPoint[];
}

export interface TechnicalDecisionCandidate {
  modelId: string;
  modelLabel: string;
  role: string;
  weight: number;
  signal: 'BUY' | 'SELL' | 'HOLD';
  trendDirection: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
  confidence: number;
  note?: string;
}

export interface FundamentalLlmCandidate {
  modelId: string;
  modelLabel: string;
  role: string;
  weight: number;
  macroRegime: 'RISK_ON' | 'RISK_OFF' | 'MIXED';
  usdOutlook: 'BULLISH_USD' | 'BEARISH_USD' | 'NEUTRAL';
  xauusdImpact: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  btcusdImpact: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confidence: number;
  executiveSummary: string;
  usdDrivers: string[];
  btcDrivers: string[];
  keyCatalysts: {
    headline: string;
    affectedAsset: string;
    sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    note: string;
  }[];
}

export interface FundamentalDecisionCandidate {
  modelId: string;
  modelLabel: string;
  role: string;
  weight: number;
  macroRegime: 'RISK_ON' | 'RISK_OFF' | 'MIXED';
  usdOutlook: 'BULLISH_USD' | 'BEARISH_USD' | 'NEUTRAL';
  xauusdImpact: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  btcusdImpact: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confidence: number;
  note?: string;
}

export function weightedMedian(items: Array<{ value: number; weight: number }>): number {
  const valid = items.filter(
    (item) => Number.isFinite(item.value) && Number.isFinite(item.weight) && item.weight > 0
  );
  if (valid.length === 0) return 0;
  if (valid.length === 1) return valid[0].value;

  const sorted = [...valid].sort((a, b) => a.value - b.value);
  const totalWeight = sorted.reduce((acc, item) => acc + item.weight, 0);
  const half = totalWeight / 2;

  let cumulative = 0;
  for (let i = 0; i < sorted.length; i++) {
    cumulative += sorted[i].weight;
    if (cumulative >= half) {
      return sorted[i].value;
    }
  }
  return sorted[sorted.length - 1].value;
}

function pickWeightedCategory<T extends string>(
  votes: Array<{ category: T; weight: number }>,
  tieOrder: T[]
): T {
  const totals = new Map<T, number>();
  for (const v of votes) {
    totals.set(v.category, (totals.get(v.category) ?? 0) + Math.max(0, v.weight));
  }

  let bestCat = tieOrder[0];
  let bestScore = -1;
  for (const cat of tieOrder) {
    const score = totals.get(cat) ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestCat = cat;
    }
  }
  return bestCat;
}

export function enforceRiskGeometry(params: {
  symbol: SymbolCode;
  signal: 'BUY' | 'SELL' | 'HOLD';
  lastPrice: number;
  atr: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  invalidationLevel: number;
}): {
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  invalidationLevel: number;
  riskRewardRatio: string;
} {
  const { symbol, signal, lastPrice } = params;
  const safeAtr = Math.max(params.atr, lastPrice * 0.0015);
  const entry =
    Number.isFinite(params.entryPrice) && Math.abs(params.entryPrice - lastPrice) <= safeAtr * 2.5
      ? params.entryPrice
      : lastPrice;

  let sl = params.stopLoss;
  let tp1 = params.takeProfit1;
  let tp2 = params.takeProfit2;
  let inv = params.invalidationLevel;

  if (signal === 'BUY') {
    if (!Number.isFinite(sl) || sl >= entry - safeAtr * 0.25) sl = entry - safeAtr * 1.5;
    const risk = Math.max(safeAtr * 0.6, entry - sl);
    if (!Number.isFinite(inv) || inv > sl) inv = sl - safeAtr * 0.35;
    if (!Number.isFinite(tp1) || tp1 <= entry + safeAtr * 0.4) tp1 = entry + risk * 1.5;
    if (!Number.isFinite(tp2) || tp2 <= tp1 + safeAtr * 0.25) tp2 = entry + risk * 2.4;
  } else if (signal === 'SELL') {
    if (!Number.isFinite(sl) || sl <= entry + safeAtr * 0.25) sl = entry + safeAtr * 1.5;
    const risk = Math.max(safeAtr * 0.6, sl - entry);
    if (!Number.isFinite(inv) || inv < sl) inv = sl + safeAtr * 0.35;
    if (!Number.isFinite(tp1) || tp1 >= entry - safeAtr * 0.4) tp1 = entry - risk * 1.5;
    if (!Number.isFinite(tp2) || tp2 >= tp1 - safeAtr * 0.25) tp2 = entry - risk * 2.4;
  } else {
    if (!Number.isFinite(sl)) sl = entry - safeAtr * 1.3;
    if (!Number.isFinite(inv)) inv = entry - safeAtr * 1.65;
    if (!Number.isFinite(tp1)) tp1 = entry + safeAtr * 1.3;
    if (!Number.isFinite(tp2)) tp2 = entry - safeAtr * 1.3;
  }

  const riskDist = Math.abs(entry - sl);
  const rewardDist = Math.abs(tp1 - entry);
  const rr = riskDist > 0 ? (rewardDist / riskDist).toFixed(1) : '1.5';

  return {
    entryPrice: roundPrice(symbol, entry),
    stopLoss: roundPrice(symbol, sl),
    takeProfit1: roundPrice(symbol, tp1),
    takeProfit2: roundPrice(symbol, tp2),
    invalidationLevel: roundPrice(symbol, inv),
    riskRewardRatio: `1:${rr}`,
  };
}

export function aggregateTechnicalEnsemble(params: {
  symbol: SymbolCode;
  timeframe: Timeframe;
  snapshot: TechnicalSnapshot;
  quantMetrics: QuantProbabilityMetrics;
  quantAnalysis: AIAnalysisResult;
  llmCandidates: TechnicalLlmCandidate[];
  decisionCandidate?: TechnicalDecisionCandidate | null;
  unavailableModels?: Array<{ modelId: string; modelLabel: string; role: string; note?: string }>;
  thesisStatus: QuantProbabilityMetrics['thesisStatus'];
}): AIAnalysisResult {
  const {
    symbol,
    timeframe,
    snapshot,
    quantMetrics,
    quantAnalysis,
    llmCandidates,
    decisionCandidate,
    unavailableModels = [],
    thesisStatus,
  } = params;

  const activeVotes: EnsembleModelVote[] = [];

  for (const c of llmCandidates) {
    activeVotes.push({
      modelId: c.modelId,
      modelLabel: c.modelLabel,
      role: c.role,
      status: 'OK',
      signal: c.signal,
      trendDirection: c.trendDirection,
      confidence: Math.min(96, Math.max(1, Math.round(c.confidence))),
      weight: c.weight,
    });
  }

  if (decisionCandidate) {
    activeVotes.push({
      modelId: decisionCandidate.modelId,
      modelLabel: decisionCandidate.modelLabel,
      role: decisionCandidate.role,
      status: 'OK',
      signal: decisionCandidate.signal,
      trendDirection: decisionCandidate.trendDirection,
      confidence: Math.min(99, Math.max(1, Math.round(decisionCandidate.confidence))),
      weight: decisionCandidate.weight,
      note: decisionCandidate.note,
    });
  }

  activeVotes.push({
    modelId: 'quant-bayesian-v1',
    modelLabel: 'Quant-Bayesian Engine',
    role: 'Probabilitas Statistik & Fibonacci',
    status: 'OK',
    signal: quantAnalysis.signal,
    trendDirection: quantAnalysis.trendDirection,
    confidence: quantAnalysis.confidence,
    weight: 1.1,
  });

  // Weighted vote for final unified signal
  const signal = pickWeightedCategory(
    activeVotes.map((v) => ({
      category: v.signal,
      weight: v.weight * (0.65 + v.confidence / 150),
    })),
    ['HOLD', 'BUY', 'SELL']
  );

  const alignedVotes = activeVotes.filter((v) => v.signal === signal);
  const agreementRatio = alignedVotes.length / Math.max(1, activeVotes.length);

  const rawTrend = pickWeightedCategory(
    activeVotes.map((v) => ({
      category: v.trendDirection,
      weight: v.weight * (0.65 + v.confidence / 150),
    })),
    ['SIDEWAYS', 'BULLISH', 'BEARISH']
  );
  const trendDirection: AIAnalysisResult['trendDirection'] =
    signal === 'BUY' ? 'BULLISH' : signal === 'SELL' ? 'BEARISH' : rawTrend;

  // Weighted confidence adjusted gently by consensus unanimity
  const weightSum = activeVotes.reduce((acc, v) => acc + v.weight, 0);
  const weightedConf =
    weightSum > 0
      ? activeVotes.reduce((acc, v) => acc + v.confidence * v.weight, 0) / weightSum
      : quantAnalysis.confidence;
  const unanimityBoost = agreementRatio >= 0.75 ? 3 : agreementRatio <= 0.5 ? -4 : 0;
  const confidence = Math.min(95, Math.max(50, Math.round(weightedConf + unanimityBoost)));

  // Price level sources: LLM candidates + Quant engine (prefer candidates matching winning signal if >= 2 agree, else all price models)
  const priceSources: Array<{
    weight: number;
    entryPrice: number;
    stopLoss: number;
    takeProfit1: number;
    takeProfit2: number;
    invalidationLevel: number;
    predictedTrajectory: ForecastPoint[];
  }> = [
    ...llmCandidates.map((c) => ({
      weight: c.weight * (c.signal === signal ? 1.25 : 0.6),
      entryPrice: c.entryPrice,
      stopLoss: c.stopLoss,
      takeProfit1: c.takeProfit1,
      takeProfit2: c.takeProfit2,
      invalidationLevel: c.invalidationLevel,
      predictedTrajectory: c.predictedTrajectory,
    })),
    {
      weight: 1.1 * (quantAnalysis.signal === signal ? 1.25 : 0.65),
      entryPrice: quantAnalysis.entryPrice,
      stopLoss: quantAnalysis.stopLoss,
      takeProfit1: quantAnalysis.takeProfit1,
      takeProfit2: quantAnalysis.takeProfit2,
      invalidationLevel: quantAnalysis.invalidationLevel,
      predictedTrajectory: quantAnalysis.predictedTrajectory,
    },
  ];

  const medEntry = weightedMedian(priceSources.map((s) => ({ value: s.entryPrice, weight: s.weight })));
  const medSl = weightedMedian(priceSources.map((s) => ({ value: s.stopLoss, weight: s.weight })));
  const medTp1 = weightedMedian(priceSources.map((s) => ({ value: s.takeProfit1, weight: s.weight })));
  const medTp2 = weightedMedian(priceSources.map((s) => ({ value: s.takeProfit2, weight: s.weight })));
  const medInv = weightedMedian(
    priceSources.map((s) => ({ value: s.invalidationLevel, weight: s.weight }))
  );

  const geometry = enforceRiskGeometry({
    symbol,
    signal,
    lastPrice: snapshot.lastPrice,
    atr: snapshot.atr14,
    entryPrice: medEntry,
    stopLoss: medSl,
    takeProfit1: medTp1,
    takeProfit2: medTp2,
    invalidationLevel: medInv,
  });

  // Aggregate 6-candle forecast trajectory via weighted median
  const predictedTrajectory: ForecastPoint[] = Array.from({ length: 6 }, (_, idx) => {
    const step = idx + 1;
    const stepPts = priceSources
      .map((s) => ({
        weight: s.weight,
        pt: s.predictedTrajectory[idx],
      }))
      .filter((x): x is { weight: number; pt: ForecastPoint } => Boolean(x.pt));

    if (stepPts.length === 0) {
      return quantAnalysis.predictedTrajectory[idx];
    }

    const price = weightedMedian(stepPts.map((x) => ({ value: x.pt.price, weight: x.weight })));
    const upper = weightedMedian(stepPts.map((x) => ({ value: x.pt.upperBound, weight: x.weight })));
    const lower = weightedMedian(stepPts.map((x) => ({ value: x.pt.lowerBound, weight: x.weight })));

    return {
      step,
      label: stepPts[0].pt.label || `+${step} Candle`,
      price: roundPrice(symbol, price),
      upperBound: roundPrice(symbol, Math.max(price, upper)),
      lowerBound: roundPrice(symbol, Math.min(price, lower)),
    };
  });

  const leadLlm =
    llmCandidates.find((c) => c.signal === signal) ??
    llmCandidates[0] ??
    null;

  const ensembleAgreement = `${alignedVotes.length}/${activeVotes.length} Model Sepakat ${signal}`;
  const summaryPrefix = `[Konsensus ${ensembleAgreement} · Prob ${confidence}%] `;
  const baseSummary = leadLlm?.summary?.trim() || quantAnalysis.summary;
  const summary = baseSummary.startsWith('[Konsensus')
    ? baseSummary
    : `${summaryPrefix}${baseSummary}`;

  // Combine unique reasoning points from LLMs + Quant
  const mergedReasons: string[] = [];
  const seenReasonNorm = new Set<string>();
  const pushReason = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const norm = clean.toLowerCase().slice(0, 48);
    if (seenReasonNorm.has(norm)) return;
    seenReasonNorm.add(norm);
    mergedReasons.push(clean);
  };

  for (const c of llmCandidates) {
    for (const r of c.technicalReasoning) pushReason(r);
  }
  for (const r of quantAnalysis.technicalReasoning) {
    pushReason(r);
  }

  const allVotesForDisplay: EnsembleModelVote[] = [
    ...activeVotes,
    ...unavailableModels.map((u) => ({
      modelId: u.modelId,
      modelLabel: u.modelLabel,
      role: u.role,
      status: 'UNAVAILABLE' as const,
      signal: 'HOLD' as const,
      trendDirection: 'SIDEWAYS' as const,
      confidence: 0,
      weight: 0,
      note: u.note,
    })),
  ];

  return {
    id: `ensemble-${symbol}-${timeframe}-${Date.now()}`,
    symbol,
    timeframe,
    createdAt: Date.now(),
    signal,
    confidence,
    trendDirection,
    summary,
    technicalReasoning: mergedReasons.slice(0, 5),
    ...geometry,
    predictedTrajectory,
    modelUsed: `Aanfx Quant Desk (${activeVotes.length} Model)`,
    ensembleAgreement,
    ensembleVotes: allVotesForDisplay,
    quant: {
      ...quantMetrics,
      thesisStatus,
    },
  };
}

export function aggregateFundamentalEnsemble(params: {
  llmCandidates: FundamentalLlmCandidate[];
  decisionCandidate?: FundamentalDecisionCandidate | null;
  unavailableModels?: Array<{ modelId: string; modelLabel: string; role: string; note?: string }>;
}): FundamentalAnalysisResult {
  const { llmCandidates, decisionCandidate, unavailableModels = [] } = params;

  const activeVotes: FundamentalEnsembleVote[] = llmCandidates.map((c) => ({
    modelId: c.modelId,
    modelLabel: c.modelLabel,
    role: c.role,
    status: 'OK',
    macroRegime: c.macroRegime,
    usdOutlook: c.usdOutlook,
    xauusdImpact: c.xauusdImpact,
    btcusdImpact: c.btcusdImpact,
    confidence: Math.min(98, Math.max(1, Math.round(c.confidence))),
    weight: c.weight,
  }));

  if (decisionCandidate) {
    activeVotes.push({
      modelId: decisionCandidate.modelId,
      modelLabel: decisionCandidate.modelLabel,
      role: decisionCandidate.role,
      status: 'OK',
      macroRegime: decisionCandidate.macroRegime,
      usdOutlook: decisionCandidate.usdOutlook,
      xauusdImpact: decisionCandidate.xauusdImpact,
      btcusdImpact: decisionCandidate.btcusdImpact,
      confidence: Math.min(99, Math.max(1, Math.round(decisionCandidate.confidence))),
      weight: decisionCandidate.weight,
      note: decisionCandidate.note,
    });
  }

  const macroRegime = pickWeightedCategory(
    activeVotes.map((v) => ({ category: v.macroRegime, weight: v.weight * (0.65 + v.confidence / 150) })),
    ['MIXED', 'RISK_ON', 'RISK_OFF']
  );
  const usdOutlook = pickWeightedCategory(
    activeVotes.map((v) => ({ category: v.usdOutlook, weight: v.weight * (0.65 + v.confidence / 150) })),
    ['NEUTRAL', 'BULLISH_USD', 'BEARISH_USD']
  );
  const xauusdImpact = pickWeightedCategory(
    activeVotes.map((v) => ({ category: v.xauusdImpact, weight: v.weight * (0.65 + v.confidence / 150) })),
    ['NEUTRAL', 'BULLISH', 'BEARISH']
  );
  const btcusdImpact = pickWeightedCategory(
    activeVotes.map((v) => ({ category: v.btcusdImpact, weight: v.weight * (0.65 + v.confidence / 150) })),
    ['NEUTRAL', 'BULLISH', 'BEARISH']
  );

  const weightSum = activeVotes.reduce((acc, v) => acc + v.weight, 0);
  const confidence = Math.min(
    96,
    Math.max(
      45,
      Math.round(
        weightSum > 0
          ? activeVotes.reduce((acc, v) => acc + v.confidence * v.weight, 0) / weightSum
          : 60
      )
    )
  );

  const leadLlm =
    llmCandidates.find((c) => c.macroRegime === macroRegime && c.usdOutlook === usdOutlook) ??
    llmCandidates[0];

  const agreedCount = activeVotes.filter((v) => v.macroRegime === macroRegime).length;
  const ensembleAgreement = `${agreedCount}/${activeVotes.length} Model Sepakat ${macroRegime}`;

  const dedupeStrings = (arr: string[], limit: number): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const s of arr) {
      const clean = s.trim();
      const norm = clean.toLowerCase().slice(0, 44);
      if (!clean || seen.has(norm)) continue;
      seen.add(norm);
      out.push(clean);
      if (out.length >= limit) break;
    }
    return out;
  };

  const usdDrivers = dedupeStrings(
    llmCandidates.flatMap((c) => c.usdDrivers),
    4
  );
  const btcDrivers = dedupeStrings(
    llmCandidates.flatMap((c) => c.btcDrivers),
    4
  );

  const keyCatalysts: FundamentalAnalysisResult['keyCatalysts'] = [];
  const seenHeadlines = new Set<string>();
  for (const c of llmCandidates) {
    for (const k of c.keyCatalysts) {
      const norm = k.headline.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48);
      if (!norm || seenHeadlines.has(norm)) continue;
      seenHeadlines.add(norm);
      keyCatalysts.push(k);
      if (keyCatalysts.length >= 6) break;
    }
    if (keyCatalysts.length >= 6) break;
  }

  const allVotes: FundamentalEnsembleVote[] = [
    ...activeVotes,
    ...unavailableModels.map((u) => ({
      modelId: u.modelId,
      modelLabel: u.modelLabel,
      role: u.role,
      status: 'UNAVAILABLE' as const,
      macroRegime: 'MIXED' as const,
      usdOutlook: 'NEUTRAL' as const,
      xauusdImpact: 'NEUTRAL' as const,
      btcusdImpact: 'NEUTRAL' as const,
      confidence: 0,
      weight: 0,
      note: u.note,
    })),
  ];

  return {
    id: `fund-ensemble-${Date.now()}`,
    createdAt: Date.now(),
    modelUsed: `Aanfx Makro Desk (${activeVotes.length} Model)`,
    ensembleAgreement,
    ensembleVotes: allVotes,
    macroRegime,
    usdOutlook,
    xauusdImpact,
    btcusdImpact,
    confidence,
    executiveSummary: leadLlm
      ? `[Konsensus ${ensembleAgreement}] ${leadLlm.executiveSummary}`
      : `Konsensus menetapkan rejim makro ${macroRegime}.`,
    usdDrivers,
    btcDrivers,
    keyCatalysts,
  };
}
