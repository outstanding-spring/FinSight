import React, { useEffect, useRef, useState } from 'react';
import { Bot, ExternalLink, LoaderCircle, Send, Sparkles, UserRound } from 'lucide-react';

const examples = [
  '삼성전자 2025년 3분기 매출과 영업이익을 알려줘',
  'SK하이닉스 2025년 사업보고서의 부채비율은?',
  '삼성전자와 SK하이닉스의 2025년 3분기 영업이익률을 비교해줘',
];

function AnswerText({ text, sources = [] }) {
  return text.split(/(\[\d+\])/g).map((part, index) => {
    const match = part.match(/^\[(\d+)\]$/);
    const source = match && sources.find(item => item.number === Number(match[1]));
    return source
      ? <a key={index} href={source.url} target="_blank" rel="noreferrer">{part}</a>
      : <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

export default function ChatPanel() {
  const [status, setStatus] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    fetch('/api/ai/status').then(response => {
      if (!response.ok) throw new Error('설정 상태를 확인하지 못했습니다.');
      return response.json();
    }).then(setStatus).catch(() => setError('AI 서버에 연결하지 못했습니다.'));
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [messages, pending]);

  const send = async event => {
    event.preventDefault();
    const question = input.trim();
    if (!question || pending || !status?.configured) return;
    const next = [...messages, { role: 'user', content: question }];
    setMessages(next);
    setInput('');
    setError('');
    setPending(true);
    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next.slice(-12).map(({ role, content }) => ({ role, content: content.slice(0, 4000) })) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'AI 응답을 받지 못했습니다.');
      setMessages(old => [...old, { role: 'assistant', content: data.text, sources: data.sources || [] }]);
    } catch (failure) {
      setMessages(old => old.slice(0, -1));
      setInput(question);
      setError(failure.message || 'AI 조회에 실패했습니다.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="content chat-content">
      <div className="chat-heading">
        <div className="section-kicker">FINANCIAL RESEARCH · AI CHAT</div>
        <h1>AI 공시 검색 <span>✦</span></h1>
        <p>기업과 기간을 자연어로 질문하고 DART 공시를 근거로 답변을 받아보세요.</p>
      </div>
      <section className="card chat-card">
        <div className="chat-status">
          <div><Sparkles size={16} /><b>재무 공시 도우미</b></div>
          <span className={status?.configured ? 'chat-ready' : 'chat-off'}>{status ? status.configured ? '연결 준비 완료' : 'API 설정 필요' : '설정 확인 중'}</span>
        </div>
        {status && !status.configured && <div className="chat-setup">
          <b>{status.openaiConfigured ? 'DART API 연결이 필요합니다.' : 'OpenAI API 연결이 필요합니다.'}</b>
          <p>프로젝트의 <code>.env.local</code>에 {!status.openaiConfigured && <><code>OPENAI_API_KEY</code>{!status.dartConfigured ? '와 ' : '를 '}</>}{!status.dartConfigured && <><code>DART_API_KEY</code>를 </>}설정하고 개발 서버를 다시 시작하세요.</p>
        </div>}
        <div className="chat-messages" aria-live="polite">
          {messages.length === 0 && <div className="chat-empty">
            <div className="chat-empty-icon"><Bot size={23} /></div>
            <b>어떤 기업을 살펴볼까요?</b>
            <p>예시를 선택하거나 질문을 입력하세요.</p>
            <div className="chat-examples">{examples.map(example => <button type="button" key={example} onClick={() => setInput(example)}>{example}</button>)}</div>
          </div>}
          {messages.map((message, index) => <div className={'chat-message ' + message.role} key={index}>
            <div className="chat-avatar">{message.role === 'user' ? <UserRound size={15} /> : <Bot size={15} />}</div>
            <div className="chat-bubble">
              <b>{message.role === 'user' ? '나' : 'FinSight AI'}</b>
              <div className="chat-text"><AnswerText text={message.content} sources={message.sources} /></div>
              {message.sources?.length > 0 && <div className="chat-sources">
                <span>공시 출처</span>
                {message.sources.map(source => <a key={source.number} href={source.url} target="_blank" rel="noreferrer">[{source.number}] {source.title} <ExternalLink size={12} /></a>)}
              </div>}
            </div>
          </div>)}
          {pending && <div className="chat-pending"><LoaderCircle size={15} className="spin" /> 공시를 조회하고 답변을 작성하고 있습니다.</div>}
          <div ref={endRef} />
        </div>
        {error && <div className="chat-error" role="alert">{error}</div>}
        <form className="chat-form" onSubmit={send}>
          <textarea value={input} maxLength={2000} onChange={event => setInput(event.target.value)}
            placeholder="기업명, 사업연도, 궁금한 지표를 입력하세요"
            onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(event); } }} />
          <button type="submit" disabled={!status?.configured || !input.trim() || pending}><Send size={16} /> 보내기</button>
        </form>
        <p className="chat-disclosure">질문과 대화 내용, 조회한 공개 DART 데이터가 OpenAI API로 전송됩니다. 업로드한 PDF와 직접 입력한 수치는 자동 전송되지 않습니다. API 사용료가 발생할 수 있습니다.</p>
      </section>
    </div>
  );
}
