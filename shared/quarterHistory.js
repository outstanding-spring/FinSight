import { mapDartAccounts } from './dartAccounts.js';
import { calculateMetrics } from './financialMetrics.js';

const codes = ['11013','11012','11014','11011'];
const incomeKeys = ['revenue','operatingIncome','netIncome'];
const balanceKeys = ['assets','equity','liabilities','currentAssets','currentLiabilities'];
const rows = [...incomeKeys,...balanceKeys,'operatingCashFlow','capex']
  .map(key => ({key,label:key,required:false}));
export const reportKey = (year, quarter) => year + ':' + codes[quarter-1];
export function recentQuarters(year, reportCode) {
  const quarter = codes.indexOf(reportCode)+1;
  if (!quarter || !Number.isInteger(Number(year))) return [];
  const end = Number(year)*4+quarter-1;
  return Array.from({length:4},(_,i)=>{
    const n=end-3+i;
    return {year:Math.floor(n/4),quarter:n%4+1};
  });
}
function preceding({year,quarter}) {
  return quarter===1 ? {year:year-1,quarter:4} : {year,quarter:quarter-1};
}
export function neededReports(periods) {
  const keys = new Set();
  for (const period of periods) {
    const prev=preceding(period);
    keys.add(reportKey(period.year,period.quarter));
    keys.add(reportKey(prev.year,prev.quarter));
  }
  return [...keys];
}
function mapped(report, code, industryCode, cumulative=false) {
  if (!report || report.status!=='000') return {};
  const list = cumulative ? report.list.map(item => ['IS','CIS'].includes(item.sj_div)
    ? {...item,thstrm_amount:item.thstrm_add_amount,frmtrm_amount:item.frmtrm_add_amount} : item) : report.list;
  return mapDartAccounts(list,code,rows,{industryCode}).mapped;
}
const number = value => value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
const subtract = (a,b) => a===null || b===null ? '' : Math.round((a-b)*100)/100;
export function buildQuarterHistory(periods, reports, industryCode) {
  return periods.map(period=>{
    const {year,quarter}=period;
    const prev=preceding(period);
    const raw=reports[reportKey(year,quarter)];
    const previous=reports[reportKey(prev.year,prev.quarter)];
    if (!raw || raw.status!=='000') return {...period,label:year+'년 '+quarter+'분기',metrics:[],available:false};
    const current=mapped(raw,codes[quarter-1],industryCode);
    const opening=mapped(previous,codes[prev.quarter-1],industryCode);
    if (quarter===4) {
      const nineMonths=mapped(previous,'11011',industryCode,true);
      for (const key of incomeKeys) {
        current[key]={current:subtract(number(current[key]?.current),number(nineMonths[key]?.current)),
          prev:subtract(number(current[key]?.prev),number(nineMonths[key]?.prev))};
      }
    }
    if (quarter>1) {
      for (const key of ['operatingCashFlow','capex']) {
        current[key]={...current[key],current:subtract(number(current[key]?.current),number(opening[key]?.current))};
      }
    }
    for (const key of balanceKeys) {
      current[key]={current:current[key]?.current ?? '',prev:opening[key]?.current ?? ''};
    }
    const metrics=calculateMetrics(rows.map(row=>({...row,...current[row.key]})));
    return {...period,label:year+'년 '+quarter+'분기',metrics,available:true};
  });
}
