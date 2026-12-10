import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import App from './App.jsx';

/* Fluid viewport scale from redesigned MentorMap UI */
function setScale() {
  const w = window.innerWidth;
  const s = w < 760 ? 1 : Math.min(1.32, Math.max(1, 1 + (w - 1366) / 3600));
  document.documentElement.style.setProperty('--s', s.toFixed(3));
}
setScale();
window.addEventListener('resize', setScale);

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
