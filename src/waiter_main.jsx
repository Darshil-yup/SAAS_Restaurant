import React from 'react';
import ReactDOM from 'react-dom/client';
import { PosProvider } from './context/PosContext';
import { WaiterApp } from './waiter_mobile/WaiterApp';
import { installCrashReporter } from './services/crashReporter';
import './index.css';
import './admin/vanilla.css'; // EXPERIMENT: neutral colours; delete this line to undo
import './admin/playfair.css'; // EXPERIMENT: Playfair for headings; delete this line to undo
import './admin/corners.css'; // EXPERIMENT: hard corners; delete this line to undo

installCrashReporter({ source: 'waiter' });

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <PosProvider>
      <WaiterApp />
    </PosProvider>
  </React.StrictMode>
);
