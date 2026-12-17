import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { createDexieRepositories } from '@dft/storage';
import { App } from './app/App';
import { protectStorage } from './app/backup';
import './styles.css';

// Offline support; a new version reloads the page as soon as it is active (game state is saved per dart).
registerSW({ immediate: true });
// Ask the browser to keep this app's data when space runs low (phase 10).
void protectStorage();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App repos={createDexieRepositories()} />
  </StrictMode>,
);
