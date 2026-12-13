import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { ensureBaseStructure } from './db/seed';
import { requestPersistence } from './lib/storage';

async function boot() {
  try {
    await ensureBaseStructure();
  } catch (e) {
    console.error('Inicializace databáze selhala', e);
  }
  // Požádat o trvalé úložiště (iOS/Safari i Chromium) – omezí riziko automatického smazání dat.
  requestPersistence();
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
boot();
