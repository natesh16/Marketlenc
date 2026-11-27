import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from '../components/Layout';
import { ToastProvider } from '../components/ToastContext';
import AlertsPage from '../features/alerts/AlertsPage';
import DashboardPage from '../features/dashboard/DashboardPage';
import FundamentalPage from '../features/fundamental/FundamentalPage';
import ResearchPage from '../features/research/ResearchPage';

export default function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<DashboardPage />} />
            <Route path="fundamental" element={<FundamentalPage />} />
            <Route path="fundamental/:symbol" element={<FundamentalPage />} />
            <Route path="research" element={<ResearchPage />} />
            <Route path="research/:symbol" element={<ResearchPage />} />
            <Route path="alerts" element={<AlertsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}
