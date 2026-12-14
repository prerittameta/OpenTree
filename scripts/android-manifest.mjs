/**
 * Lets the Android app answer to app.opentree.family://auth-callback, the address Google
 * sign-in comes back to. The android/ folder is generated in CI by "npx cap add android",
 * so this runs after that, every time, and leaves a manifest that already has it alone.
 *
 *   node scripts/android-manifest.mjs [path to AndroidManifest.xml]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SCHEME = 'app.opentree.family';
export const HOST = 'auth-callback';

const FILTER = `            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${SCHEME}" android:host="${HOST}" />
            </intent-filter>
`;

/** The manifest with the sign-in return added to the main activity. Throws if it cannot find the activity. */
export function withSignInReturn(manifest) {
  if (manifest.includes(`android:scheme="${SCHEME}"`)) return manifest;
  const activity = manifest.match(/<activity\b[^>]*android:name="[^"]*MainActivity"[^>]*>/);
  if (!activity) throw new Error('No MainActivity in the manifest.');
  if (activity[0].endsWith('/>')) throw new Error('MainActivity has no body to put the intent filter in.');
  const end = manifest.indexOf('</activity>', activity.index);
  if (end < 0) throw new Error('MainActivity is not closed.');
  const at = manifest.lastIndexOf('\n', end) + 1;
  return manifest.slice(0, at) + FILTER + manifest.slice(at);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2] ?? 'android/app/src/main/AndroidManifest.xml';
  const before = readFileSync(path, 'utf8');
  const after = withSignInReturn(before);
  if (after !== before) writeFileSync(path, after);
  console.log(after === before ? `${path}: already answers to ${SCHEME}://${HOST}` : `${path}: now answers to ${SCHEME}://${HOST}`);
}
