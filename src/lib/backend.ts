/**
 * What the app needs from a server: a way to sign in, and a way to read and change
 * the tree as the signed-in account. The server decides what each account may read
 * and change; nothing here does.
 *
 * `supabase.ts` talks to the hosted project. The tests and the practice mode of the
 * dev server use the same rules in a database of their own.
 */

/**
 * What Google says about someone who signed in with it, and the only things the app
 * takes from it: a name and the address of a picture. They are offered when the person
 * starts a tree or joins one, and are theirs to change.
 */
export interface GoogleDetails {
  given: string;
  surname: string;
  /** An https address on Google's picture servers, or nothing. */
  photoUrl?: string;
}

export interface Account {
  id: string;
  email: string;
  /** Only for an account that signed in with Google. */
  google?: GoogleDetails;
}

export type Row = Record<string, unknown>;

/** A request the server turned down, or one that never reached it. */
export class Refusal extends Error {
  /**
   * The database's own code where it gave one: 42501 for "not allowed", 22023 for
   * something typed wrongly. 'network' when the server could not be reached, 'rate'
   * when too much was asked too quickly, 'link' for a sign-in link that no longer works,
   * 'google-off' when the project does not offer Google sign-in.
   */
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'Refusal';
    this.code = code;
  }
}

/** Reading and changing the tree as the signed-in account. Every method can throw a Refusal. */
export interface Store {
  /**
   * Every row the account may read from a table, or from a function that answers
   * like one. `order` names the columns that tell rows apart, for reading in pages.
   */
  rows(source: string, order: string[], isFunction?: boolean): Promise<Row[]>;
  /** Calls one of the database's functions and returns its answer. */
  call(fn: string, args: Row): Promise<unknown>;
  /**
   * Changes columns of the one row whose `key` column is `id`. False when the
   * rules let the account change no such row.
   */
  change(table: string, key: string, id: string, values: Row): Promise<boolean>;
}

export interface Backend extends Store {
  /** The account signed in on this device, if any. Also finishes a sign-in when the page was opened from a link. */
  account(): Promise<Account | null>;
  /** Calls back whenever someone signs in or out, in this tab or another. Returns a function that stops it. */
  watch(onChange: (account: Account | null) => void): () => void;
  /** Emails a sign-in link that comes back to `returnTo`. */
  sendLink(email: string, returnTo: string): Promise<void>;
  /**
   * Leaves for Google, which sends the person back to `returnTo` with a one-time code.
   * Resolves once the page is on its way; the account arrives through `account()` or `watch()` after.
   */
  signInWithGoogle(returnTo: string): Promise<void>;
  signOut(): Promise<void>;
  /** Only in the practice mode of the dev server, where no email is sent: stands in for opening the link. */
  openPracticeLink?(email: string): Promise<void>;
}
