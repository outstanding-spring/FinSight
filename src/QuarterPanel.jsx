import React, { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight } from 'lucide-react';
import { calculateMetrics } from '../shared/financialMetrics.js';

const definitions=calculateMetrics([]);
const colors=['#4065d5','#16a085','#e28a32','#a05bcd','#df587e','#54718f','#b88c36','#5a9a42','#5661ab'];
export default function QuarterPanel({periods,loading,error,onCompare}) {
  const [enabled,setEnabled]=useState(()=>new Set(definitions.map(x=>x.key)));
  const data=useMemo(()=>periods.map(p=>({label:p.label,...Object.fromEntries((p.metrics||[]).map(m=>[m.key,m.value]))})),[periods]);
  const toggle=key=>setEnabled(old=>{const next=new Set(old);next.has(key)?next.delete(key):next.add(key);return next;});
  const charts=[['%','비율 지표'],['억원','현금흐름']].map(([unit,title])=>({unit,title,metrics:definitions.filter(m=>m.unit===unit&&enabled.has(m.key))})).filter(c=>c.metrics.length);
  return <section className="card quarter-panel" id="step-3">
    <div className="result-title"><div><div className="section-kicker">STEP 03 · QUARTERLY TRENDS</div><h2>최근 4개 분기 분석</h2><p>공시 기준 분기 실적입니다. 4분기 손익과 현금흐름은 연간 누적에서 3분기 누적을 차감합니다.</p></div><button className="analyze-btn" onClick={onCompare}>경쟁사 비교하기 <ArrowRight size={15}/></button></div>
    {loading?<p>분기 공시를 조회하고 있습니다…</p>:error?<p className="dart-error">{error}</p>:!periods.length?<p className="quarter-hint">DART 공시 조회에서 전부 불러오기를 누르면 최근 4개 분기 그래프가 표시됩니다.</p>:<>
      <div className="metric-toggles">{definitions.map((m,i)=><button key={m.key} type="button" aria-pressed={enabled.has(m.key)} onClick={()=>toggle(m.key)}><i style={{background:colors[i]}}/>{m.name}</button>)}</div>
      {periods.some(p=>!p.available)&&<p className="dart-error">일부 분기 공시를 조회하지 못했습니다. 확인되지 않은 값은 그래프에서 비워 둡니다.</p>}
      {charts.map(chart=><div className="quarter-chart" key={chart.unit}><h3>{chart.title} ({chart.unit})</h3><ResponsiveContainer width="100%" height={260}><LineChart data={data} margin={{top:12,right:20,left:8,bottom:4}}><CartesianGrid strokeDasharray="3 3" stroke="#e8edf3"/><XAxis dataKey="label" tick={{fontSize:11}}/><YAxis tick={{fontSize:11}} width={66}/><Tooltip itemSorter={item=>-Number(item.value)} formatter={(v,name)=>[Number(v).toLocaleString('ko-KR',{maximumFractionDigits:2})+' '+chart.unit,name]}/>{chart.metrics.map(m=><Line key={m.key} type="linear" dataKey={m.key} name={m.name} stroke={colors[definitions.findIndex(d=>d.key===m.key)]} strokeWidth={2} dot={{r:3}} connectNulls={false}/>)}</LineChart></ResponsiveContainer></div>)}
      <p className="quarter-hint">ROE·ROA는 분기 순이익과 직전·당분기 말 평균 잔액을 사용하며 연율화하지 않습니다. 공시 또는 비교값이 없으면 해당 점을 표시하지 않습니다.</p>
    </>}
  </section>;
}
