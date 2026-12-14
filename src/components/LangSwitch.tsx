import { t, useLanguage } from '../lib/i18n';

/** हिन्दी and English stay written in both, so the control itself needs no translation. */
export function LangSwitch({ className }: { className?: string }) {
  const { lang, setLang } = useLanguage();
  return (
    <div className={`segmented lang-switch${className ? ` ${className}` : ''}`} role="group" aria-label={t(lang, 'language')}>
      <button type="button" aria-pressed={lang === 'hi'} onClick={() => setLang('hi')}>
        हिन्दी
      </button>
      <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
        English
      </button>
    </div>
  );
}
