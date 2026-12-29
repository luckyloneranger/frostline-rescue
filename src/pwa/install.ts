// Install-prompt handling. Spec 7.1: no prompt before gameplay, so the browser's automatic
// install banner is suppressed and the event is kept. Installing still works from the browser
// menu; a later Settings entry can call promptInstall() on a direct player action.

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const INSTALLABLE_EVENT = 'fr-pwa-installable';

let deferred: InstallPromptEvent | null = null;

export function captureInstallPrompt(target: Pick<Window, 'addEventListener' | 'dispatchEvent'>): void {
  target.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    target.dispatchEvent(new Event(INSTALLABLE_EVENT));
  });
  target.addEventListener('appinstalled', () => {
    deferred = null;
  });
}

export function canInstall(): boolean {
  return deferred !== null;
}

/** Show the browser install dialog; call only from a player's tap. Resolves to the outcome. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const ev = deferred;
  if (!ev) return 'unavailable';
  deferred = null;
  await ev.prompt();
  return (await ev.userChoice).outcome;
}
