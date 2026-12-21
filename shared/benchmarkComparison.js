export function assessBenchmark(metric, benchmark, industryCode, equity, periodType) {
  if (!benchmark || !Number.isFinite(metric.value)) return null;
  if (/^(64|65|66)/.test(String(industryCode || ''))) return null;
  if (['debtRatio','roe'].includes(metric.key) && (equity == null || equity === '' || Number(equity)<=0)) return null;
  const reference=benchmark.metrics?.[metric.key];
  if (!reference || (reference.annualOnly && periodType!=='annual')) return null;
  const difference=metric.value-reference.value;
  const favorable=reference.direction==='lower' ? difference<0 : difference>0;
  return {...reference,state:Math.abs(difference)<0.00001?'equal':favorable?'positive':'negative'};
}
