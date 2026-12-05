import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);

// Workspace state restoration: remember the last visited route so a refresh,
// offline reopen or PWA relaunch lands where the user left off.
const LAST_ROUTE_KEY = 'md1106-last-route';
try {
  const saved = sessionStorage.getItem(LAST_ROUTE_KEY);
  if (saved && saved !== window.location.pathname && saved.startsWith('/')) {
    window.history.replaceState(null, '', saved);
  }
} catch { /* storage unavailable */ }
window.addEventListener('beforeunload', () => {
  try { sessionStorage.setItem(LAST_ROUTE_KEY, window.location.pathname + window.location.search); } catch { /* ignore */ }
});

// Register the service worker in production builds (HTTPS or localhost).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
