import React from 'react';
import ErrorPage from './ErrorPage.jsx';

export default class AppErrorBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('FinSight 화면 오류', error, info);
  }

  render() {
    if (this.state.error) {
      return <ErrorPage error={this.state.error} onRetry={() => window.location.reload()} />;
    }
    return this.props.children;
  }
}
