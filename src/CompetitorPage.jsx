import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BarChart3, Search } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { calculateMetrics } from '../shared/financialMetrics.js';
import { mapDartAccounts } from '../shared/dartAccounts.js';

const reports=[['11013','1분기'],['11012','반기'],['11014','3분기'],['11011','사업보고서']];
const palette=['#4165d5','#159678'];
const fmt=value=>value==null?'—':Number(value).toLocaleString('ko-KR',{maximumFractionDigits:2});
const blankRows=template=>template.map(r=>({...r,current:'',prev:'',source:undefined}));
const sameContext=(a,b)=>!a||a.year===b.year&&a.reportCode===b.reportCode&&a.fsDiv===b.fsDiv;

function AmountInput({value,onChange,label,disabled}) {
  const [integer,...fraction]=String(value??'').split('.');
  const display=integer.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction.length?'.'+fraction.join('.'):'');
  return <input disabled={disabled} aria-label={label} inputMode="decimal" value={display} onChange={e=>{
    const raw=e.target.value.replaceAll(',','');
    if (/^-?\d*(\.\d*)?$/.test(raw)) onChange(raw);
  }} placeholder="—"/>;
}

function CompanyInput({index,model,template,context,onChange,onBusyChange}) {
  const [query,setQuery]=useState(''),[matches,setMatches]=useState([]),[loading,setLoading]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    if(!query.trim()||query===model.selectedName){setMatches([]);return;}
    let cancelled=false;
    const timer=setTimeout(async()=>{
      try {
        const response=await fetch('/api/dart/companies?q='+encodeURIComponent(query.trim()));
        const data=await response.json();
        if(!response.ok)throw Error(data.error||'기업 검색에 실패했습니다.');
        if(!cancelled)setMatches(data.list||[]);
      } catch(e){if(!cancelled)setError(e.message);}
    },250);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[query,model.selectedName]);
  async function load(item) {
    setLoading(true);onBusyChange(index,true);setError('');setMatches([]);setQuery(item.name);
    try {
      const params=new URLSearchParams({corpCode:item.corpCode,...context});
      const response=await fetch('/api/dart/financials?'+params);
      const data=await response.json();
      if(!response.ok||data.status!=='000')throw Error(data.message||data.error||'공시를 조회하지 못했습니다.');
      const {mapped,issues}=mapDartAccounts(data.list,context.reportCode,template,{industryCode:data.industryCode});
      if(!Object.keys(mapped).length)throw Error('비교할 계정을 찾지 못했습니다.');
      onChange({...model,name:item.name,selectedName:item.name,rows:template.map(r=>({...r,current:'',prev:'',...mapped[r.key]})),
        context:{...context,corpCode:item.corpCode},issues});
    }catch(e){setError(e.message);setQuery(model.selectedName||'');}
    finally{setLoading(false);onBusyChange(index,false);}
  }
  function editRow(key,field,value) {
    setQuery('');
    onChange({...model,context:null,selectedName:'',issues:[],rows:model.rows.map(r=>r.key===key?{...r,[field]:value}:r)});
  }
  return <section className="compare-input card" style={{'--company-color':palette[index]}}>
    <div className="compare-company-title"><span>{index===0?'A':'B'}</span><h3>{index===0?'기준 기업':'비교 기업'}</h3></div>
    <label className="compare-label">기업명<input disabled={loading} value={model.name} onChange={e=>onChange({...model,name:e.target.value})} placeholder="기업명 입력"/></label>
    <label className="compare-label" htmlFor={'compare-search-'+index}>DART 기업 검색</label>
    <div className="dart-search-wrap"><Search size={15}/><input disabled={loading} id={'compare-search-'+index} value={query} onChange={e=>{setQuery(e.target.value);setError('');}} placeholder="기업명 또는 종목코드"/>
      {matches.length>0&&<div className="dart-results">{matches.map(item=><button key={item.corpCode} disabled={loading} onClick={()=>load(item)}><b>{item.name}</b><small>{item.stockCode||'비상장'}</small></button>)}</div>}
    </div>
    <p className="compare-source">{loading?'공시 조회 중…':model.context?'DART 공시 불러옴 · '+model.context.year+'년':'직접 입력 가능'}</p>
    {error&&<p className="dart-error">{error}</p>}
    {model.issues?.length>0&&<details className="compare-issues"><summary>공시 계정 확인 사항 {model.issues.length}개</summary>{model.issues.map(i=><p key={i.key}>{i.label} · {i.reason}</p>)}</details>}
    <div className="compare-input-table">
      <div className="compare-input-row compare-head"><span>계정 (억원)</span><span>비교값</span><span>당기</span></div>
      {model.rows.map(r=><div className="compare-input-row" key={r.key}><span>{r.label}</span>
        <AmountInput disabled={loading} label={(model.name||'기업')+' '+r.label+' 비교값'} value={r.prev} onChange={v=>editRow(r.key,'prev',v)}/>
        <AmountInput disabled={loading} label={(model.name||'기업')+' '+r.label+' 당기'} value={r.current} onChange={v=>editRow(r.key,'current',v)}/>
      </div>)}
    </div>
  </section>;
}

export default function CompetitorPage({company,initialRows,template,initialContext,initialPeriods,hasAnalysis,year,reportCode,basis,onBack}) {
  const initialSelection=initialContext||{year,reportCode,fsDiv:basis==='연결'?'CFS':'OFS'};
  const [context,setContext]=useState(()=>({year:initialSelection.year,reportCode:initialSelection.reportCode,fsDiv:initialSelection.fsDiv}));
  const [models,setModels]=useState(()=>[
    {name:hasAnalysis?company:'',selectedName:hasAnalysis?company:'',rows:hasAnalysis?initialRows:blankRows(template),context:hasAnalysis?initialContext:null,issues:[]},
    {name:'',selectedName:'',rows:blankRows(template),context:null,issues:[]},
  ]);
  const [snapshot,setSnapshot]=useState(null),[error,setError]=useState(''),[trends,setTrends]=useState([[],[]]),[loading,setLoading]=useState(false);
  const [busy,setBusy]=useState([false,false]);
  const [metricKey,setMetricKey]=useState('operatingMargin');
  function invalidate(){setSnapshot(null);setTrends([[],[]]);setError('');}
  function changeModel(index,model){setModels(old=>old.map((m,i)=>i===index?model:m));invalidate();}
  function changeContext(field,value){setContext(old=>({...old,[field]:value}));invalidate();}
  async function compare() {
    if(models.some(m=>!m.name.trim())){setError('두 기업의 이름을 입력해주세요.');return;}
    if(models.some(m=>!sameContext(m.context,context))){setError('조회한 공시와 선택한 기간·기준이 다릅니다. 해당 기업의 공시를 다시 불러와주세요.');return;}
    const metrics=models.map(m=>calculateMetrics(m.rows));
    if(metrics.some(list=>!list.some(m=>Number.isFinite(m.value)))){setError('각 기업에 계산 가능한 재무 계정을 입력해주세요.');return;}
    if(!metrics[0].some((m,i)=>Number.isFinite(m.value)&&Number.isFinite(metrics[1][i]?.value))){
      setError('두 기업에 공통으로 계산할 수 있는 지표가 없습니다. 같은 계정을 입력해주세요.');return;
    }
    setError('');setSnapshot({names:models.map(m=>m.name),metrics,sources:models.map(m=>Boolean(m.context))});setTrends([[],[]]);
    setTimeout(()=>document.getElementById('compare-step-2')?.scrollIntoView({behavior:'smooth'}),50);
    if(!models.some(m=>m.context))return;
    setLoading(true);
    try{
      const histories=await Promise.all(models.map(async (m,i)=>{
        if(!m.context)return [];
        if(i===0&&initialPeriods?.length&&m.context.corpCode===initialContext?.corpCode&&sameContext(initialContext,context))return initialPeriods;
        try{
          const response=await fetch('/api/dart/quarters?'+new URLSearchParams(m.context));
          const data=await response.json();
          return response.ok?data.periods||[]:[];
        }catch{return [];}
      }));
      setTrends(histories);
    }finally{setLoading(false);}
  }
  const definitions=useMemo(()=>calculateMetrics([]),[]);
  const selected=definitions.find(m=>m.key===metricKey);
  const comparisonData=snapshot?snapshot.names.map((name,i)=>({name,value:snapshot.metrics[i].find(m=>m.key===metricKey)?.value??null})):[];
  const trendData=useMemo(()=>{
    const labels=[...new Set(trends.flat().map(p=>p.label))].sort((a,b)=>parseInt(a)-parseInt(b)||Number(a.match(/(\d)분기/)?.[1])-Number(b.match(/(\d)분기/)?.[1]));
    return labels.map(label=>({label,...Object.fromEntries(trends.map((list,i)=>[i===0?'a':'b',list.find(p=>p.label===label)?.metrics.find(m=>m.key===metricKey)?.value??null]))}));
  },[trends,metricKey]);
  return <div className="content analyst-content competitor-page">
    <button className="secondary-btn" onClick={onBack}><ArrowLeft size={15}/> 재무 분석으로 돌아가기</button>
    <div className="welcome-row"><div><div className="eyebrow">COMPETITOR COMPARISON</div><h1>경쟁사 비교</h1><p>두 기업의 재무지표와 분기별 흐름을 비교합니다.</p></div></div>
    <section className="card compare-step">
      <div className="section-kicker">STEP 01 · DATA INPUT</div><h2>두 기업 재무 데이터 입력</h2>
      <p className="compare-description">같은 보고서와 연결 기준으로 조회하거나 각 기업의 금액을 직접 입력하세요.</p>
      <div className="compare-context">
        <label>사업연도<input type="number" min="2000" max={new Date().getFullYear()} value={context.year} onChange={e=>changeContext('year',e.target.value)}/></label>
        <label>보고서<select value={context.reportCode} onChange={e=>changeContext('reportCode',e.target.value)}>{reports.map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>
        <label>재무제표 기준<select value={context.fsDiv} onChange={e=>changeContext('fsDiv',e.target.value)}><option value="CFS">연결</option><option value="OFS">별도</option></select></label>
      </div>
      <div className="compare-input-grid">{models.map((model,i)=><CompanyInput key={i} index={i} model={model} template={template} context={context} onChange={m=>changeModel(i,m)} onBusyChange={(index,value)=>setBusy(old=>old.map((v,j)=>j===index?value:v))}/>)}</div>
      {error&&<p className="dart-error">{error}</p>}
      <div className="compare-actions"><button className="analyze-btn" disabled={loading||busy.some(Boolean)} onClick={compare}><BarChart3 size={15}/> 비교 분석 실행</button></div>
    </section>
    {snapshot&&<>
      <section className="compare-step compare-results" id="compare-step-2">
        <div className="section-kicker">STEP 02 · ANALYSIS RESULTS</div><h2>지표별 기업 비교</h2>
        <p className="compare-description">{context.year}년 · {reports.find(r=>r[0]===context.reportCode)?.[1]} · {context.fsDiv==='CFS'?'연결':'별도'} 기준</p>
        <div className="compare-result-grid">{definitions.map(metric=><article className="card compare-metric" key={metric.key}>
          <div className="compare-metric-group">{metric.group}</div><h3>{metric.name}</h3>
          <div className="compare-values">{snapshot.names.map((name,i)=><div key={i}><span><i style={{background:palette[i]}}/>{name}</span><strong>{fmt(snapshot.metrics[i].find(m=>m.key===metric.key)?.value)} <small>{metric.unit}</small></strong></div>)}</div>
          <p>{metric.note}</p>
        </article>)}</div>
      </section>
      <section className="card compare-step compare-charts">
        <div className="section-kicker">STEP 03 · COMPARISON CHARTS</div><h2>비교 그래프</h2>
        <label className="compare-chart-select">비교 지표<select value={metricKey} onChange={e=>setMetricKey(e.target.value)}>{definitions.map(m=><option key={m.key} value={m.key}>{m.name}</option>)}</select></label>
        <h3>{selected.name} · 선택 기간 비교 ({selected.unit})</h3>
        <ResponsiveContainer width="100%" height={210}><BarChart data={comparisonData} layout="vertical" margin={{left:12,right:30,top:8,bottom:8}}><CartesianGrid strokeDasharray="3 3" horizontal={false}/><XAxis type="number"/><YAxis type="category" dataKey="name" width={100}/><Tooltip formatter={v=>fmt(v)+' '+selected.unit}/><Bar dataKey="value" name={selected.name} barSize={25}>{comparisonData.map((d,i)=><Cell key={i} fill={palette[i]}/>)}</Bar></BarChart></ResponsiveContainer>
        <h3>최근 4개 분기 추이</h3>
        {loading?<p className="compare-description">분기 공시를 조회하고 있습니다…</p>:trendData.length?<ResponsiveContainer width="100%" height={260}><LineChart data={trendData} margin={{top:12,right:20,left:8,bottom:8}}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="label" tick={{fontSize:11}}/><YAxis width={65} tick={{fontSize:11}}/><Tooltip formatter={v=>fmt(v)+' '+selected.unit} itemSorter={item=>-Number(item.value)}/>{snapshot.names.map((name,i)=><Line key={i} dataKey={i===0?'a':'b'} name={name} stroke={palette[i]} strokeWidth={2} connectNulls={false}/>)}</LineChart></ResponsiveContainer>:<p className="compare-description">4분기 추이는 DART에서 불러온 기업에 표시됩니다. 직접 입력한 기업의 추이는 제공되지 않습니다.</p>}
        {!loading&&snapshot.sources.map((loaded,i)=>!loaded?<p className="compare-description" key={i}>{snapshot.names[i]}은 직접 입력 데이터로 분기 추이가 없습니다.</p>:!trends[i].some(p=>p.available)?<p className="compare-description" key={i}>{snapshot.names[i]}의 분기 공시를 조회하지 못했습니다.</p>:null)}
        <div className="compare-legend">{snapshot.names.map((name,i)=><span key={i}><i style={{background:palette[i]}}/>{name}</span>)}</div>
      </section>
    </>}
  </div>;
}
