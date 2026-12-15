import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './lib/firebase';
import { registerApiHandler } from '@appdeploy/client';
import { handleFirestoreApiRequest } from './lib/firestoreApi';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

registerApiHandler(handleFirestoreApiRequest);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
