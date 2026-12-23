import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

if (window.location.hostname === '127.0.0.1') {
  // YouTube refuses most music videos on pages opened by IP address, but plays them on localhost.
  const url = new URL(window.location.href);
  url.hostname = 'localhost';
  window.location.replace(url);
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
