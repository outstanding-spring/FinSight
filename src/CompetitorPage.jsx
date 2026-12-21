import React, { useEffect, useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { calculateMetrics } from '../shared/financialMetrics.js';
import { mapDartAccounts } from '../shared/dartAccounts.js';

const rows=Object.keys({revenue:1,operatingIncome:1,netIncome:1,assets:1,equity:1,liabilities:1,currentAssets:1,currentLiabilities:1,operatingCashFlow:1,capex:1})
  .map(key=>({key,label:key,required:false}));
export default function CompetitorPage({company,results,year,reportCode,basis,onBack}) {
  const [query,setQuery]=useState(''),[matches,setMatches]=useState([]),[peer,setPeer]=useState(null);
  const [metrics,setMetrics]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  useEffect(()=>{
    if (!query.trim() || peer?.name===query) {setMatches([]);return;}
    let cancelled=false;
    const timer=setTimeout(async()=>{
      try {
        const response=await fetch('/api/dart/companies?q='+encodeURIComponent(query.trim()));
        const data=await response.json();
        if (!response.ok) throw new Error(data.error);
        if (!cancelled) setMatches(data.list||[]);
      } catch { if (!cancelled) setError('기업 검색에 실패했습니다.'); }
    },250);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[query,peer]);
  async function load(item) {
    setPeer(item);setQuery(item.name);setMatches([]);setMetrics([]);setError('');setLoading(true);
    try {
      const params=new URLSearchParams({corpCode:item.corpCode,year,reportCode,fsDiv:basis==='연결'?'CFS':'OFS'});
      const response=await fetch('/api/dart/financials?'+params);
      const data=await response.json();
      if (!response.ok || data.status!=='000') throw new Error(data.message||data.error||'공시를 조회하지 못했습니다.');
      const {mapped}=mapDartAccounts(data.list,reportCode,rows,{industryCode:data.industryCode});
      setMetrics(calculateMetrics(rows.map(r=>({...r,...mapped[r.key]}))));
    } catch (e) {setError(e.message);} finally {setLoading(false);}
  }
  const format=m=>m?.value==null?'—':m.value.toLocaleString('ko-KR',{maximumFractionDigits:1})+' '+m.unit;
  return <div className="content analyst-content competitor-page">
    <button className="secondary-btn" onClick={onBack}><ArrowLeft size={15}/> 재무 분석으로 돌아가기</button>
    <div className="welcome-row"><div><div className="eyebrow">COMPETITOR COMPARISON</div><h1>경쟁사 비교</h1><p>{year}년 · {basis} 기준으로 동일 보고서의 지표를 비교합니다.</p></div></div>
    <section className="card peer-card"><label htmlFor="peer-search">비교할 기업 검색</label><div className="dart-search-wrap"><Search size={15}/><input id="peer-search" value={query} placeholder="기업명 또는 종목코드" onChange={e=>{setQuery(e.target.value);setPeer(null);setMetrics([]);setError('');}}/>
      {matches.length>0&&<div className="dart-results">{matches.map(item=><button key={item.corpCode} onClick={()=>load(item)} disabled={loading}><b>{item.name}</b><small>{item.stockCode||'비상장'}</small></button>)}</div>}</div>
      {loading&&<p>공시 조회 중…</p>}{error&&<p className="dart-error">{error}</p>}
      {!results.length&&<p>기준 기업의 지표를 보려면 재무 분석을 먼저 실행하세요.</p>}
      <div className="table-scroll"><table className="peer-table"><thead><tr><th>지표</th><th>{company||'기준 기업'}</th><th>{peer?.name||'비교 기업'}</th></tr></thead><tbody>{(results.length?results:metrics).map(m=><tr key={m.key}><td>{m.name}</td><td>{format(results.find(x=>x.key===m.key))}</td><td>{format(metrics.find(x=>x.key===m.key))}</td></tr>)}</tbody></table></div>
      <p className="quarter-hint">조회되지 않은 계정은 —로 표시합니다. 분기 손익과 연간 손익은 선택한 보고서 기준입니다.</p>
    </section>
  </div>;
}
