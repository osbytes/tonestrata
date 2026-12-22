import '@fontsource-variable/schibsted-grotesk';
import '@fontsource/commit-mono/400.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { insideDiscord, insideTelegram } from './studio/hosts.ts';
import { Studio } from './studio/Studio.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Studio />
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator && !insideDiscord() && !insideTelegram())
  // Without it the studio still works, only not offline.
  addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
