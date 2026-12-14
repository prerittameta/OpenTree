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
import { LanguageProvider } from './lib/i18n';

const root = createRoot(document.getElementById('root')!);

// The built app does not run inside another site's page, where its buttons could be
// pressed by a click meant for something else. A host should also send the header
// "Content-Security-Policy: frame-ancestors 'none'", which a page cannot set for itself.
const framed = import.meta.env.PROD && window.top !== window.self;

if (framed) root.render(<p>Open Tree does not open inside another page. Open it in its own tab.</p>);
else void connect().then((backend) =>
  root.render(
    <StrictMode>
      <LanguageProvider>
        <App backend={backend} />
      </LanguageProvider>
    </StrictMode>,
  ),
);
