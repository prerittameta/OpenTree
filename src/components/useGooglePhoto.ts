import { useEffect, useState } from 'react';
import { loadPhoto } from '../lib/google';

export type GooglePhoto = { step: 'none' } | { step: 'loading' } | { step: 'ready'; photo: string } | { step: 'failed' };

/** Fetches the person's Google picture, once, as a small stored photo. 'none' when there is no picture to offer. */
export function useGooglePhoto(address: string | undefined): GooglePhoto {
  const [state, setState] = useState<GooglePhoto>(address ? { step: 'loading' } : { step: 'none' });
  useEffect(() => {
    if (!address) return setState({ step: 'none' });
    let current = true;
    setState({ step: 'loading' });
    loadPhoto(address).then(
      (photo) => current && setState({ step: 'ready', photo }),
      () => current && setState({ step: 'failed' }),
    );
    return () => {
      current = false;
    };
  }, [address]);
  return state;
}
