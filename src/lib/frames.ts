/** Whether the dotted family frames are drawn. Kept on this device, like the theme. */
export const FRAMES_KEY = 'open-tree:frames';

/** Frames are shown until someone turns them off. */
export const DEFAULT_FRAMES = true;

/** Only an explicit "off" hides the frames. Anything else, including a blank store, shows them. */
export function parseFramesShown(value: unknown): boolean {
  return value === 'off' ? false : DEFAULT_FRAMES;
}

export function loadFramesShown(storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  try {
    return parseFramesShown(storage.getItem(FRAMES_KEY));
  } catch {
    return DEFAULT_FRAMES;
  }
}

/** Returns false when the browser refuses to remember the choice. */
export function saveFramesShown(shown: boolean, storage: Pick<Storage, 'setItem'> = localStorage): boolean {
  try {
    storage.setItem(FRAMES_KEY, shown ? 'on' : 'off');
    return true;
  } catch {
    return false;
  }
}
