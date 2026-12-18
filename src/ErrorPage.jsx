import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

export default function ErrorPage({
  error,
  onRetry = () => window.location.reload(),
  code = '500',
  title = '화면을 불러오지 못했습니다',
  description = '분석 화면을 표시하는 중 문제가 발생했습니다. 다시 불러오거나 처음 화면으로 이동해주세요.',
  showRetry = true,
}) {
  return (
    <main className="error-page" role="alert" aria-live="assertive">
      <section className="error-card">
        <div className="error-icon"><AlertTriangle size={23} /></div>
        <div className="error-eyebrow">FINSIGHT AI · ERROR {code}</div>
        <h1>{title}</h1>
        <p>{description}</p>
        <div className="error-actions">
          {showRetry && <button type="button" className="error-primary" onClick={onRetry}><RotateCcw size={15} /> 다시 불러오기</button>}
          <button type="button" className="error-secondary" onClick={() => { window.location.href = '/'; }}><Home size={15} /> 처음 화면으로</button>
        </div>
        {error?.message && <details className="error-details"><summary>오류 정보</summary><pre>{error.message}</pre></details>}
        <small className="error-foot">입력 중인 값은 새로고침하면 초기화될 수 있습니다.</small>
      </section>
    </main>
  );
}
