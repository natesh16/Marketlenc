import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import BackgroundPicker from '../components/BackgroundPicker';
import Layout from '../components/Layout';
import { ToastProvider } from '../components/ToastContext';
import { AuthProvider, RequireAuth } from '../features/auth/AuthContext';

const LoginPage = lazy(() => import('../features/auth/LoginPage'));
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage'));
const FundamentalPage = lazy(() => import('../features/fundamental/FundamentalPage'));
const ResearchPage = lazy(() => import('../features/research/ResearchPage'));
const NewsPage = lazy(() => import('../features/news/NewsPage'));
const AlertsPage = lazy(() => import('../features/alerts/AlertsPage'));
const InPlayPage = lazy(() => import('../features/intraday/InPlayPage'));
const ChartsPage = lazy(() => import('../features/charts/ChartsPage'));
const AlgoTradingPage = lazy(() => import('../features/algo-trading/AlgoTradingPage'));
const StrategyBuilderPage = lazy(() => import('../features/algo-trading/StrategyBuilderPage'));
const StrategyLibraryPage = lazy(() => import('../features/algo-trading/StrategyLibraryPage'));
const AlgoHistoryPage = lazy(() => import('../features/algo-trading/AlgoHistoryPage'));
const SignalsPage = lazy(() => import('../features/algo-trading/SignalsPage'));
const GoldIntelligencePage = lazy(() => import('../features/gold/GoldIntelligencePage'));
const WatchlistPage = lazy(() => import('../features/watchlist/WatchlistPage'));

function RouteFallback() {
  return (
    <div className="card" style={{ margin: '24px auto', maxWidth: 420, textAlign: 'center' }}>
      <p className="muted">Loading view…</p>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <BackgroundPicker />
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                element={
                  <RequireAuth>
                    <Layout />
                  </RequireAuth>
                }
              >
                <Route index element={<DashboardPage />} />
                <Route path="charts" element={<ChartsPage />} />
                <Route path="charts/:symbol" element={<ChartsPage />} />
                <Route path="fundamental" element={<FundamentalPage />} />
                <Route path="fundamental/:symbol" element={<FundamentalPage />} />
                <Route path="research" element={<ResearchPage />} />
                <Route path="research/:symbol" element={<ResearchPage />} />
                <Route path="signals" element={<SignalsPage />} />
                <Route path="news" element={<NewsPage />} />
                <Route path="gold" element={<GoldIntelligencePage />} />
                <Route path="watchlist" element={<WatchlistPage />} />
                <Route path="alerts" element={<AlertsPage />} />
                <Route path="in-play" element={<InPlayPage />} />
                <Route path="in-play/:symbol" element={<InPlayPage />} />
                <Route path="algo-trading" element={<AlgoTradingPage />} />
                <Route path="algo-trading/strategy-builder" element={<StrategyBuilderPage />} />
                <Route path="algo-trading/strategies" element={<StrategyLibraryPage />} />
                <Route path="algo-trading/history" element={<AlgoHistoryPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
