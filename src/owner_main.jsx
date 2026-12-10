import React from 'react';
import ReactDOM from 'react-dom/client';
import { OwnerApp } from './owner/OwnerApp';
import { createOwnerClient } from './owner/lib/client';
import './index.css';
import './admin/admin.css';
import './admin/vanilla.css'; // EXPERIMENT: neutral colours; delete this line to undo
import './admin/playfair.css'; // EXPERIMENT: Playfair for headings; delete this line to undo
import './admin/corners.css'; // EXPERIMENT: hard corners; delete this line to undo

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <OwnerApp client={createOwnerClient()} />
  </React.StrictMode>
);
