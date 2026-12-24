import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import AppErrorBoundary from './AppErrorBoundary.jsx';
import ErrorPage from './ErrorPage.jsx';
import './style.css';
import './results.css';
import './competitor.css';

const path = window.location.pathname.replace(/\/+$/, '') || '/';
const page = path === '/' ? <App /> : path === '/error'
  ? <ErrorPage />
  : <ErrorPage code="404" title="페이지를 찾을 수 없습니다" description="주소를 확인하거나 처음 화면으로 이동해주세요." showRetry={false} />;

createRoot(document.getElementById('root')).render(<React.StrictMode><AppErrorBoundary>{page}</AppErrorBoundary></React.StrictMode>);
