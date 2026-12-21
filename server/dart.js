import AdmZip from 'adm-zip';
import { XMLParser } from 'fast-xml-parser';
import { findDartAccount } from '../shared/dartAccounts.js';

const parser = new XMLParser({ ignoreAttributes: true, trimValues: true, parseTagValue: false });
let companyCache;
const industryCache = new Map();

export async function getCompanyIndustry(corpCode, apiKey) {
  if (!/^\d{8}$/.test(String(corpCode)) || !apiKey) return '';
  if (industryCache.has(corpCode)) return industryCache.get(corpCode);
  const params = new URLSearchParams({ crtfc_key: apiKey, corp_code: corpCode });
  const response = await fetch('https://opendart.fss.or.kr/api/company.json?' + params, {
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) return '';
  const payload = await response.json();
  const code = payload.status === '000' ? String(payload.induty_code || '') : '';
  if (code) industryCache.set(corpCode, code);
  return code;
}

async function companies(apiKey) {
  if (companyCache) return companyCache;
  if (!apiKey) throw new Error('DART API 키가 설정되지 않았습니다.');
  const response = await fetch('https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=' + encodeURIComponent(apiKey), {
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('DART 기업 목록을 불러오지 못했습니다.');
  const zip = new AdmZip(Buffer.from(await response.arrayBuffer()));
  const entry = zip.getEntry('CORPCODE.xml') || zip.getEntries().find(item => item.entryName.toLowerCase().endsWith('.xml'));
  if (!entry) throw new Error('DART 기업 목록 형식이 올바르지 않습니다.');
  const list = parser.parse(entry.getData().toString('utf8'))?.result?.list;
  companyCache = (Array.isArray(list) ? list : list ? [list] : [])
    .filter(item => item.corp_code && item.corp_name)
    .map(item => ({
      corpCode: String(item.corp_code),
      name: String(item.corp_name),
      stockCode: String(item.stock_code || '').trim(),
      modifyDate: String(item.modify_date || ''),
    }));
  return companyCache;
}

export async function searchCompanies(query, apiKey, limit = 20) {
  const q = String(query || '').trim().toLocaleLowerCase('ko-KR').slice(0, 80);
  if (!q) return [];
  const list = await companies(apiKey);
  return list
    .filter(company => company.name.toLocaleLowerCase('ko-KR').includes(q) || company.stockCode.includes(q))
    .sort((a, b) => Number(b.name.toLocaleLowerCase('ko-KR') === q || b.stockCode === q)
      - Number(a.name.toLocaleLowerCase('ko-KR') === q || a.stockCode === q)
      || Number(Boolean(b.stockCode)) - Number(Boolean(a.stockCode)) || a.name.localeCompare(b.name, 'ko'))
    .slice(0, limit);
}

export async function getFinancials({ corpCode, year, reportCode, fsDiv }, apiKey) {
  if (!/^\d{8}$/.test(String(corpCode)) || !/^20\d{2}$/.test(String(year))
    || !['11013', '11012', '11014', '11011'].includes(reportCode) || !['CFS', 'OFS'].includes(fsDiv)) {
    throw new Error('기업, 사업연도, 보고서 종류, 연결 기준을 확인해주세요.');
  }
  if (!apiKey) throw new Error('DART API 키가 설정되지 않았습니다.');
  const params = new URLSearchParams({
    crtfc_key: apiKey, corp_code: corpCode, bsns_year: year, reprt_code: reportCode, fs_div: fsDiv,
  });
  const response = await fetch('https://opendart.fss.or.kr/api/fnlttSinglAcntAll.json?' + params, {
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('DART 재무제표 조회에 실패했습니다.');
  const payload = await response.json();
  return {
    status: String(payload.status || ''),
    message: String(payload.message || ''),
    list: Array.isArray(payload.list) ? payload.list : [],
  };
}

export async function searchFilings({ corpCode, startDate, endDate, type }, apiKey) {
  if (!/^\d{8}$/.test(String(corpCode)) || !/^20\d{6}$/.test(String(startDate))
    || !/^20\d{6}$/.test(String(endDate)) || startDate > endDate
    || !['ALL', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].includes(type)) {
    throw new Error('공시 검색의 기업과 날짜 범위를 확인해주세요.');
  }
  if (!apiKey) throw new Error('DART API 키가 설정되지 않았습니다.');
  const params = new URLSearchParams({
    crtfc_key: apiKey, corp_code: corpCode, bgn_de: startDate, end_de: endDate,
    last_reprt_at: 'Y', page_count: '30', sort: 'date', sort_mth: 'desc',
  });
  if (type !== 'ALL') params.set('pblntf_ty', type);
  const response = await fetch('https://opendart.fss.or.kr/api/list.json?' + params, {
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('DART 공시 목록 조회에 실패했습니다.');
  const payload = await response.json();
  if (payload.status !== '000' && payload.status !== '013') throw new Error(payload.message || '공시 목록 조회에 실패했습니다.');
  return Array.isArray(payload.list) ? payload.list.map(item => ({
    receipt: item.rcept_no, title: item.report_nm, filedAt: item.rcept_dt, company: item.corp_name,
  })) : [];
}

const accounts = [
  ['revenue', '매출액', ['IS', 'CIS'], ['매출액', '영업수익', '수익매출액']],
  ['operatingIncome', '영업이익', ['IS', 'CIS'], ['영업이익', '영업이익손실']],
  ['netIncome', '당기순이익', ['IS', 'CIS'], ['당기순이익', '당기순이익손실', '분기순이익', '분기순이익손실', '반기순이익', '반기순이익손실', '연결총당기순이익']],
  ['assets', '자산총계', ['BS'], ['자산총계']],
  ['equity', '자본총계', ['BS'], ['자본총계', '자본총액']],
  ['liabilities', '부채총계', ['BS'], ['부채총계']],
  ['currentAssets', '유동자산', ['BS'], ['유동자산']],
  ['currentLiabilities', '유동부채', ['BS'], ['유동부채']],
  ['operatingCashFlow', '영업활동 현금흐름', ['CF'], ['영업활동현금흐름', '영업활동으로인한현금흐름']],
];

export function summarizeFinancials(payload, reportCode) {
  const annual = reportCode === '11011';
  const number = value => value === null || value === undefined || value === '' ? null : Number(String(value).replaceAll(',', ''));
  const toEok = value => {
    const parsed = number(value);
    return parsed === null || !Number.isFinite(parsed) ? null : Math.round(parsed / 1000000) / 100;
  };
  const rows = {};
  for (const [key, label, statements] of accounts) {
    const found = findDartAccount(payload.list, key);
    if (!found) continue;
    const income = statements.includes('IS');
    const cashflow = statements.includes('CF');
    const current = cashflow ? found.thstrm_add_amount || found.thstrm_amount : found.thstrm_amount;
    const previous = income && !annual ? found.frmtrm_q_amount
      : cashflow ? found.frmtrm_add_amount || found.frmtrm_q_amount || found.frmtrm_amount : found.frmtrm_amount;
    const currency = found.currency || 'KRW';
    rows[key] = {
      label, current: current || null, previous: previous || null, currency,
      ...(currency === 'KRW' ? { currentEok: toEok(current), previousEok: toEok(previous) } : {}),
    };
  }
  const ratio = (a, b) => a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b) || b === 0
    ? null : Math.round(a / b * 10000) / 100;
  const growth = row => {
    const a = number(row?.current), b = number(row?.previous);
    return a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b) || b === 0
      ? null : Math.round((a - b) / Math.abs(b) * 10000) / 100;
  };
  const sameCurrency = (a, b) => a && b && a.currency === b.currency;
  return {
    comparison: annual ? '전년 대비' : '전년 동기 대비',
    cashflowPeriod: annual ? '연간' : '사업연도 누적',
    accounts: rows,
    ratiosPercent: {
      revenueGrowth: growth(rows.revenue),
      operatingIncomeGrowth: growth(rows.operatingIncome),
      operatingMargin: sameCurrency(rows.operatingIncome, rows.revenue)
        ? ratio(number(rows.operatingIncome.current), number(rows.revenue.current)) : null,
      netMargin: sameCurrency(rows.netIncome, rows.revenue)
        ? ratio(number(rows.netIncome.current), number(rows.revenue.current)) : null,
      debtToEquity: sameCurrency(rows.liabilities, rows.equity)
        ? ratio(number(rows.liabilities.current), number(rows.equity.current)) : null,
    },
  };
}
