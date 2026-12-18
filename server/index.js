import dotenv from 'dotenv';
import path from 'node:path';
import express from 'express';
import AdmZip from 'adm-zip';
import { XMLParser } from 'fast-xml-parser';

const app = express();
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
const port = Number(process.env.API_PORT || 8787);
const apiKey = process.env.DART_API_KEY || process.env.DART_KEY || '';
const xmlParser = new XMLParser({ ignoreAttributes: true, trimValues: true, parseTagValue: false });
let companyCache;

app.disable('x-powered-by');
app.get('/api/dart/status', (_req, res) => {
  res.json({ configured: Boolean(apiKey) });
});

async function getCompanies() {
  if (companyCache) return companyCache;
  if (!apiKey) throw new Error('DART_API_KEY가 설정되지 않았습니다.');

  const response = await fetch(`https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=${encodeURIComponent(apiKey)}`, {
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('DART 기업 목록을 불러오지 못했습니다.');

  const zip = new AdmZip(Buffer.from(await response.arrayBuffer()));
  const entry = zip.getEntry('CORPCODE.xml') || zip.getEntries().find(item => item.entryName.toLowerCase().endsWith('.xml'));
  if (!entry) throw new Error('DART 기업 목록 형식이 올바르지 않습니다.');
  const parsed = xmlParser.parse(entry.getData().toString('utf8'));
  const list = parsed?.result?.list;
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

app.get('/api/dart/companies', async (req, res) => {
  const query = String(req.query.q || '').trim().toLocaleLowerCase('ko-KR');
  if (query.length < 1) return res.json({ list: [] });
  try {
    const companies = await getCompanies();
    const matches = companies
      .filter(company => company.name.toLocaleLowerCase('ko-KR').includes(query) || company.stockCode.includes(query))
      .sort((a, b) => Number(Boolean(b.stockCode)) - Number(Boolean(a.stockCode)) || a.name.localeCompare(b.name, 'ko'))
      .slice(0, 20);
    return res.json({ list: matches });
  } catch (error) {
    return res.status(502).json({ error: error.message || 'DART 기업 검색에 실패했습니다.' });
  }
});

app.get('/api/dart/financials', async (req, res) => {
  const corpCode = String(req.query.corpCode || '');
  const year = String(req.query.year || '');
  const reportCode = String(req.query.reportCode || '');
  const fsDiv = String(req.query.fsDiv || '');
  if (!/^\d{8}$/.test(corpCode) || !/^20\d{2}$/.test(year) || !['11013', '11012', '11014', '11011'].includes(reportCode) || !['CFS', 'OFS'].includes(fsDiv)) {
    return res.status(400).json({ error: '기업, 사업연도, 보고서 종류, 연결 기준을 확인해주세요.' });
  }
  if (!apiKey) return res.status(503).json({ error: '서버에 DART API 키가 설정되지 않았습니다.' });

  const params = new URLSearchParams({
    crtfc_key: apiKey,
    corp_code: corpCode,
    bsns_year: year,
    reprt_code: reportCode,
    fs_div: fsDiv,
  });
  try {
    const response = await fetch(`https://opendart.fss.or.kr/api/fnlttSinglAcntAll.json?${params}`, {
      signal: AbortSignal.timeout(20000),
    });
    const payload = await response.json();
    if (!response.ok) return res.status(502).json({ error: 'DART 재무제표 조회에 실패했습니다.' });
    return res.json({
      status: String(payload.status || ''),
      message: String(payload.message || ''),
      list: Array.isArray(payload.list) ? payload.list : [],
    });
  } catch (_error) {
    return res.status(502).json({ error: 'DART 재무제표 서버에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.' });
  }
});

app.listen(port, () => {
  console.log(`FinSight API server listening on http://localhost:${port}`);
});
