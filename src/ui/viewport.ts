/**
 * An iPhone home-screen app draws under the status bar, but iOS can report a viewport that is
 * short by the status bar's height, leaving a bare strip at the bottom of the screen. When the
 * shortfall is exactly that sort of size, use the real screen height instead.
 */
function fit(): void {
  const root = document.documentElement;
  const installed = (navigator as { standalone?: boolean }).standalone === true;
  const portrait = innerHeight > innerWidth;
  const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  const across = portrait ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
  const gap = full - innerHeight;
  // The width test leaves iPad split view and floating windows alone.
  if (installed && innerWidth === across && gap > 0 && gap <= 70) root.style.setProperty('--app-height', `${full}px`);
  else root.style.removeProperty('--app-height');
}
fit();
addEventListener('resize', fit);
