import { createRoot } from 'react-dom/client';
import App from '@/app/App';
import '@/styles/index.css';

if (location.pathname.startsWith('/guide')) {
  const hash = location.hash || '#/guide' + location.pathname.slice('/guide'.length);
  history.replaceState(null, '', '/' + hash);
}
createRoot(document.getElementById('root')!).render(<App />);
