import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

const canRegister =
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' ||
    ['localhost', '127.0.0.1'].includes(window.location.hostname));

if (canRegister) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
