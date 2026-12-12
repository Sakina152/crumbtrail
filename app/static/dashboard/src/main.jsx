import React from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import './styles.css';
import App from './App';

// Follow Jira's light/dark theme (sets data-color-mode on <html>).
view.theme.enable().catch(() => {});

createRoot(document.getElementById('root')).render(<App />);
