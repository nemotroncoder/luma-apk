import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminView } from './components/views/AdminView';
import { runGlobalForceResetIfNeeded } from './lib/reset';
import './index.css';

async function bootstrap() {
  const didReset = await runGlobalForceResetIfNeeded();
  const rootEl = document.getElementById('root');
  if (rootEl) {
    createRoot(rootEl).render(
      <ErrorBoundary>
        <BrowserRouter>
          <Routes>
            <Route path="/admin" element={<AdminView />} />
            <Route path="/*" element={<App forceLogin={didReset} />} />
          </Routes>
        </BrowserRouter>
      </ErrorBoundary>
    );
  }
}

void bootstrap();
