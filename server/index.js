import dotenv from 'dotenv';
import path from 'node:path';
import express from 'express';
import { getCompanyIndustry, getFinancials, searchCompanies } from './dart.js';
import { answerChat } from './chat.js';
import { getQuarterHistory } from './quarters.js';
import { getBenchmarks } from './benchmarks.js';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
const app = express();
const port = Number(process.env.API_PORT || 8787);
const dartKey = process.env.DART_API_KEY || process.env.DART_KEY || '';
const openaiKey = process.env.OPENAI_API_KEY || '';
const model = process.env.OPENAI_MODEL || 'gpt-5.4-mini';

app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

app.get('/api/dart/status', (_req, res) => res.json({ configured: Boolean(dartKey) }));
app.get('/api/benchmarks', (_req,res) => res.json(getBenchmarks()));
app.get('/api/dart/quarters', async (req,res) => {
  try { return res.json(await getQuarterHistory(req.query,dartKey)); }
  catch (error) { return res.status(400).json({error:error.message || '분기 조회에 실패했습니다.'}); }
});
app.get('/api/dart/companies', async (req, res) => {
  try {
    return res.json({ list: await searchCompanies(req.query.q, dartKey) });
  } catch (_error) {
    return res.status(502).json({ error: 'DART 기업 검색에 실패했습니다. API 설정과 연결 상태를 확인해주세요.' });
  }
});
app.get('/api/dart/financials', async (req, res) => {
  try {
    const [financials, industryCode] = await Promise.all([
      getFinancials(req.query, dartKey),
      getCompanyIndustry(String(req.query.corpCode || ''), dartKey).catch(() => ''),
    ]);
    return res.json({ ...financials, industryCode });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'DART 재무제표 조회에 실패했습니다.' });
  }
});

app.get('/api/ai/status', (_req, res) => {
  res.json({ configured: Boolean(openaiKey && dartKey), openaiConfigured: Boolean(openaiKey), dartConfigured: Boolean(dartKey), model });
});
app.post('/api/ai/chat', async (req, res) => {
  if (!openaiKey || !dartKey) return res.status(503).json({ error: 'OpenAI와 DART API 키 설정이 필요합니다.' });
  const messages = req.body?.messages;
  if (!Array.isArray(messages) || !messages.length || messages.length > 12
    || messages.some(item => !item || !['user', 'assistant'].includes(item.role)
      || typeof item.content !== 'string' || !item.content.trim() || item.content.length > 4000)
    || messages.at(-1).role !== 'user') {
    return res.status(400).json({ error: '대화 내용을 확인해주세요.' });
  }
  try {
    return res.json(await answerChat(messages, { openaiKey, dartKey, model }));
  } catch (error) {
    const message = error.name === 'TimeoutError' || error.name === 'AbortError'
      ? 'AI 응답 시간이 초과됐습니다. 질문을 좁혀 다시 시도해주세요.'
      : error.message || 'AI 조회에 실패했습니다.';
    return res.status(502).json({ error: message });
  }
});

app.listen(port, () => console.log('FinSight API server listening on http://localhost:' + port));
