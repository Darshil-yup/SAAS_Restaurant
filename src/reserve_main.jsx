import React from 'react';
import ReactDOM from 'react-dom/client';
import { ReservePage } from './reserve/ReservePage';
import './reserve/reserve.css';
import './admin/vanilla.css'; // EXPERIMENT: neutral colours; delete this line to undo
import './admin/playfair.css'; // EXPERIMENT: Playfair for headings; delete this line to undo
import './admin/corners.css'; // EXPERIMENT: hard corners; delete this line to undo
// EXPERIMENT: the phone's address bar takes the page's floor colour instead of Brand Red; delete with the imports above
const paintAddressBar = () => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
paintAddressBar();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintAddressBar);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ReservePage />
  </React.StrictMode>
);
