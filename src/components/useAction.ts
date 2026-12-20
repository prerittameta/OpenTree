import { useRef, useState } from 'react';
import { explainAction, type Action } from '../lib/family';
import { useLanguage } from '../lib/i18n';

/** Runs an action, keeps its buttons still while it runs, and says in plain words why the server refused it. */
export function useAction(action: Action) {
  const { lang } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A second press before the first has finished is ignored, even before the screen has caught up.
  const running = useRef(false);
  const run = async (work: () => Promise<void>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
      return true;
    } catch (cause) {
      setError(explainAction(cause, action, lang));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, error, run, clear: () => setError('') };
}
