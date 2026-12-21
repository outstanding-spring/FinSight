export function calculateMetrics(rows) {
  const val = x => x === '' || x === null || x === undefined || !Number.isFinite(Number(x)) ? null : Number(x);
  const v = Object.fromEntries(rows.map(r => [r.key, { p: val(r.prev), c: val(r.current) }]));
  const pct = (a,b) => a == null || b == null || b === 0 ? null : (a-b)/Math.abs(b)*100;
  const ratio = (a,b) => a == null || b == null || b === 0 ? null : a/b*100;
  const avg = (a,b) => a == null || b == null ? null : (a+b)/2;
  return [
    {key:'revenueGrowth',name:'매출 성장률',value:pct(v.revenue?.c,v.revenue?.p),unit:'%',group:'성장성',note:'매출액 전년 대비'},
    {key:'operatingGrowth',name:'영업이익 증가율',value:pct(v.operatingIncome?.c,v.operatingIncome?.p),unit:'%',group:'성장성',note:'영업이익 전년 대비'},
    {key:'operatingMargin',name:'영업이익률',value:ratio(v.operatingIncome?.c,v.revenue?.c),unit:'%',group:'수익성',note:'영업이익 ÷ 매출액'},
    {key:'netMargin',name:'순이익률',value:ratio(v.netIncome?.c,v.revenue?.c),unit:'%',group:'수익성',note:'당기순이익 ÷ 매출액'},
    {key:'roe',name:'ROE',value:ratio(v.netIncome?.c,avg(v.equity?.p,v.equity?.c)),unit:'%',group:'수익성',note:'순이익 ÷ 평균 자본'},
    {key:'roa',name:'ROA',value:ratio(v.netIncome?.c,avg(v.assets?.p,v.assets?.c)),unit:'%',group:'수익성',note:'순이익 ÷ 평균 자산'},
    {key:'debtRatio',name:'부채비율',value:ratio(v.liabilities?.c,v.equity?.c),unit:'%',group:'안정성',note:'부채총계 ÷ 자본총계'},
    {key:'currentRatio',name:'유동비율',value:ratio(v.currentAssets?.c,v.currentLiabilities?.c),unit:'%',group:'안정성',note:'유동자산 ÷ 유동부채'},
    {key:'fcf',name:'잉여현금흐름',value:v.operatingCashFlow?.c == null || v.capex?.c == null ? null : v.operatingCashFlow.c-v.capex.c,unit:'억원',group:'현금흐름',note:'영업현금흐름 − 자산 취득액'},
  ];
}
