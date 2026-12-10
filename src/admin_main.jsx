import React from 'react';
import ReactDOM from 'react-dom/client';
import { AdminApp } from './admin/AdminApp';
import { ManagerPinPrompt } from './components/ManagerPinPrompt';
import './index.css';
import './admin/admin.css';
import './admin/vanilla.css'; // EXPERIMENT: neutral colours; delete this line to undo
import './admin/playfair.css'; // EXPERIMENT: Playfair for headings; delete this line to undo
import './admin/corners.css'; // EXPERIMENT: hard corners (reception only); delete this line to undo

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AdminApp />
    <ManagerPinPrompt />
  </React.StrictMode>
);
