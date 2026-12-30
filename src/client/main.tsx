import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/frank-ruhl-libre';
import '@fontsource-variable/heebo';
import './styles.css';
import './theme.css';
import './theme-app.css';
import App from './App';
import { ToastProvider } from './components/ui';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
