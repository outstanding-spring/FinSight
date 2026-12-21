import { getCompanyIndustry, getFinancials } from './dart.js';
import { recentQuarters, neededReports, buildQuarterHistory } from '../shared/quarterHistory.js';

export async function getQuarterHistory({corpCode,year,reportCode,fsDiv}, apiKey) {
  if (!/^\d{8}$/.test(String(corpCode)) || !/^20\d{2}$/.test(String(year))
    || !['11013','11012','11014','11011'].includes(reportCode) || !['CFS','OFS'].includes(fsDiv) || !apiKey) {
    throw new Error('기업과 공시 기준을 확인해주세요.');
  }
  const periods=recentQuarters(year,reportCode);
  const keys=neededReports(periods);
  const industryCode=await getCompanyIndustry(corpCode,apiKey).catch(()=> '');
  const reports={};
  // Limit simultaneous DART requests while retaining partial results.
  for (let i=0;i<keys.length;i+=3) {
    await Promise.all(keys.slice(i,i+3).map(async key=>{
      const [reportYear,code]=key.split(':');
      try {
        reports[key]=await getFinancials({corpCode,year:reportYear,reportCode:code,fsDiv},apiKey);
      } catch { reports[key]=null; }
    }));
  }
  return {periods:buildQuarterHistory(periods,reports,industryCode),industryCode};
}
