import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from '../components/Layout';
import AlertsPage from '../features/alerts/AlertsPage';
import DashboardPage from '../features/dashboard/DashboardPage';
import FilingsPage from '../features/filings/FilingsPage';
import ResearchPage from '../features/research/ResearchPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="research" element={<ResearchPage />} />
          <Route path="research/:symbol" element={<ResearchPage />} />
          <Route path="filings" element={<FilingsPage />} />
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
