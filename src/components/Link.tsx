import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { go } from '../lib/router';

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string };

/** A link to another page of the app. It is a real link, so it opens in a new tab and shows its address; a plain click stays in the page. */
export function Link({ to, onClick, ...rest }: Props) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || rest.target === '_blank') return;
    e.preventDefault();
    go(to);
  };
  return <a {...rest} href={to} onClick={click} />;
}
