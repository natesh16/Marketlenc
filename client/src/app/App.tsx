import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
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
                <Route path="news" element={<NewsPage />} />
                <Route path="alerts" element={<AlertsPage />} />
                <Route path="in-play" element={<InPlayPage />} />
                <Route path="in-play/:symbol" element={<InPlayPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
