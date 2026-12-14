import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { ensureBaseStructure } from './db/seed';
import { initAreas } from './lib/areas';
import { requestPersistence } from './lib/storage';
import { startAutoSync } from './lib/sync';

async function boot() {
  try {
    await ensureBaseStructure();
    await initAreas();
  } catch (e) {
    console.error('Inicializace databáze selhala', e);
  }
  // Požádat o trvalé úložiště (iOS/Safari i Chromium) – omezí riziko automatického smazání dat.
  requestPersistence();
  startAutoSync();
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
boot();
