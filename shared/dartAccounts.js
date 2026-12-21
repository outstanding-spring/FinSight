const rules = {
  revenue: { label: '매출액', statements: ['IS', 'CIS'], ids: ['ifrs-full_Revenue'], names: ['매출액', '영업수익', '수익(매출액)', '매출액(영업수익)', '영업수익합계', '총영업수익'] },
  operatingIncome: { label: '영업이익', statements: ['IS', 'CIS'], ids: ['dart_OperatingIncomeLoss', 'ifrs-full_ProfitLossFromOperatingActivities'], names: ['영업이익', '영업이익(손실)', '영업손실', '영업손익'] },
  netIncome: {
    label: '당기순이익', statements: ['IS', 'CIS'], ids: ['ifrs-full_ProfitLoss'],
    names: ['당기순이익', '분기순이익', '반기순이익', '연결당기순이익', '연결분기순이익', '연결반기순이익',
      '당기순이익(손실)', '분기순이익(손실)', '반기순이익(손실)', '당기순손익', '분기순손익', '반기순손익',
      '당기순손실', '분기순손실', '반기순손실', '연결총당기순이익', '연결총분기순이익'],
  },
  assets: { label: '자산총계', statements: ['BS'], ids: ['ifrs-full_Assets'], names: ['자산총계'] },
  equity: { label: '자본총계', statements: ['BS'], ids: ['ifrs-full_Equity'], names: ['자본총계', '자본총액'] },
  liabilities: { label: '부채총계', statements: ['BS'], ids: ['ifrs-full_Liabilities'], names: ['부채총계'] },
  currentAssets: { label: '유동자산', statements: ['BS'], ids: ['ifrs-full_CurrentAssets'], names: ['유동자산'] },
  currentLiabilities: { label: '유동부채', statements: ['BS'], ids: ['ifrs-full_CurrentLiabilities'], names: ['유동부채'] },
  operatingCashFlow: { label: '영업활동 현금흐름', statements: ['CF'], ids: ['ifrs-full_CashFlowsFromUsedInOperatingActivities'], names: ['영업활동현금흐름', '영업활동으로인한현금흐름', '영업활동으로 인한 현금흐름(사용)'] },
};

const normalize = value => String(value || '').toLocaleLowerCase('ko-KR').replace(/[\s()（）·,]/g, '');

export function findDartAccount(list, key) {
  const rule = rules[key];
  if (!rule) return null;
  for (const statement of rule.statements) {
    const candidates = list.filter(item => item.sj_div === statement);
    for (const id of rule.ids) {
      const match = candidates.find(item => item.account_id === id);
      if (match) return match;
    }
    for (const name of rule.names) {
      const match = candidates.find(item => normalize(item.account_nm) === normalize(name));
      if (match) return match;
    }
  }
  return null;
}

function amount(value) {
  if (value === undefined || value === null || String(value).trim() === '' || String(value).trim() === '-') return null;
  const text = String(value).trim();
  const parsed = Number(text.replaceAll(',', '').replace(/[()]/g, ''));
  if (!Number.isFinite(parsed)) return null;
  const signed = text.startsWith('(') ? -parsed : parsed;
  return Math.round(signed / 1000000) / 100;
}

function relatedNames(list, key) {
  const patterns = {
    revenue: /매출|영업수익|수익/,
    operatingIncome: /영업이익|영업손실|영업손익/,
    netIncome: /순이익|순손실|순손익/,
    assets: /자산총계|자산합계/,
    equity: /자본총계|자본합계|자본총액/,
    liabilities: /부채총계|부채합계/,
  };
  const pattern = patterns[key];
  if (!pattern) return [];
  return [...new Set(list.filter(item => ['IS', 'CIS', 'BS'].includes(item.sj_div)
    && pattern.test(item.account_nm || '')
    && !(key === 'netIncome' && /법인세|계속영업|중단영업|지배|주당|포괄|재분류/.test(item.account_nm || '')))
    .map(item => item.account_nm))].slice(0, 3);
}

function financialIndustryEvidence(list, industryCode) {
  const sector = { '64': '금융업', '65': '보험 및 연금업', '66': '금융 및 보험 관련 서비스업' }[String(industryCode || '').slice(0, 2)];
  if (!sector) return null;
  const names = [...new Set(list.filter(item => ['IS', 'CIS'].includes(item.sj_div)
    && /^(보험수익|재보험수익|이자수익|순이자손익|수수료수익|순수수료수익|투자서비스수익|보험금융수익)/.test(normalize(item.account_nm)))
    .map(item => item.account_nm))].slice(0, 3);
  return names.length ? { sector, names } : null;
}

export function mapDartAccounts(list, reportCode, rows, { industryCode } = {}) {
  const mapped = {};
  const issues = [];
  const annual = reportCode === '11011';
  for (const row of rows) {
    if (row.key === 'capex') continue;
    const account = findDartAccount(list, row.key);
    if (!account) {
      if (row.required) {
        const industry = row.key === 'revenue' ? financialIndustryEvidence(list, industryCode) : null;
        if (industry) {
          issues.push({
            key: row.key, label: row.label, kind: 'industry',
            reason: industry.sector + ' 공시에는 ' + industry.names.join(', ')
              + ' 등의 수익 항목이 표시되고 매출액·영업수익 합계 계정은 확인되지 않았습니다. 매출액 기반 지표는 계산하지 않습니다.',
          });
          continue;
        }
        const related = relatedNames(list, row.key);
        issues.push({
          key: row.key, label: row.label, kind: 'unmatched',
          reason: '조회한 재무제표에서 대응 계정을 찾지 못했습니다.'
            + (related.length ? ' 관련 표기 ' + related.join(', ') + '.' : '')
            + ' 연결·별도 기준과 원문 공시를 확인해주세요.',
        });
      }
      continue;
    }
    const currency = account.currency || 'KRW';
    if (currency !== 'KRW') {
      if (row.required) issues.push({ key: row.key, label: row.label, kind: 'currency', reason: account.account_nm + '의 공시 통화가 ' + currency + '이므로 원화 기준 억원으로 자동 환산하지 않았습니다.' });
      continue;
    }
    const income = rules[row.key]?.statements.includes('IS');
    const cashflow = row.key === 'operatingCashFlow';
    const currentRaw = cashflow ? account.thstrm_add_amount || account.thstrm_amount : account.thstrm_amount;
    const previousRaw = income && !annual ? account.frmtrm_q_amount
      : cashflow ? account.frmtrm_add_amount || account.frmtrm_q_amount || account.frmtrm_amount
        : account.frmtrm_amount;
    const current = amount(currentRaw);
    const previous = amount(previousRaw);
    if (current !== null || previous !== null) {
      mapped[row.key] = { current: current ?? '', prev: previous ?? '', source: account.account_nm };
    }
    if (row.required && (current === null || previous === null)) {
      const comparison = income && !annual ? '전년 동기' : '비교 기간';
      const missing = [current === null && '당기', previous === null && comparison].filter(Boolean).join('·');
      issues.push({ key: row.key, label: row.label, kind: 'period', reason: account.account_nm + ' 계정은 있으나 ' + missing + ' 금액이 비어 있거나 숫자로 제공되지 않았습니다. 원문 공시를 확인해주세요.' });
    }
  }
  const capexNames = ['유형자산의취득', '무형자산의취득', '유형및무형자산의취득', '유형무형자산취득'];
  const capexRows = list.filter(item => item.sj_div === 'CF' && (item.currency || 'KRW') === 'KRW'
    && capexNames.includes(normalize(item.account_nm)));
  const combined = capexRows.filter(item => ['유형및무형자산의취득', '유형무형자산취득'].includes(normalize(item.account_nm)));
  const selected = [...new Map((combined.length ? combined : capexRows)
    .map(item => [String(item.account_id || item.account_nm) + ':' + (item.account_detail || ''), item])).values()];
  if (selected.length) {
    const sum = fields => {
      const values = selected.map(item => fields.map(field => amount(item[field])).find(value => value !== null));
      return values.some(value => value === undefined) ? '' : Math.round(values.reduce((total, value) => total + Math.abs(value), 0) * 100) / 100;
    };
    mapped.capex = {
      current: sum(['thstrm_add_amount', 'thstrm_amount']),
      prev: sum(['frmtrm_add_amount', 'frmtrm_q_amount', 'frmtrm_amount']),
      source: selected.map(item => item.account_nm).join(' + '),
    };
  }
  return { mapped, issues };
}
