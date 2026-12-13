import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/mukta/400.css';
import '@fontsource/mukta/500.css';
import '@fontsource/mukta/600.css';
import '@fontsource/tiro-devanagari-hindi/400.css';
import './tokens.css';
import './styles.css';
import App from './App';
import { connect } from './lib/connect';

const root = createRoot(document.getElementById('root')!);
void connect().then((backend) =>
  root.render(
    <StrictMode>
      <App backend={backend} />
    </StrictMode>,
  ),
);
