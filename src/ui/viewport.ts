/**
 * An iPhone home-screen app can be given a viewport that stops short of the bottom of the screen
 * by the height of the status bar. Page content is clipped there and only the page's background
 * colour is painted below it. So the strip can't be used, but it can be made to belong: the
 * background takes on the colour of whatever sits above it, and since the strip already clears
 * the home indicator, the usual bottom inset is dropped.
 */
function check(): void {
  const installed = (navigator as { standalone?: boolean }).standalone === true;
  const portrait = innerHeight > innerWidth;
  const long = Math.max(screen.width, screen.height);
  const short = Math.min(screen.width, screen.height);
  const gap = (portrait ? long : short) - innerHeight;
  // The width test leaves iPad split view and floating windows alone.
  const strip = installed && innerWidth === (portrait ? short : long) && gap >= 20 && gap <= 70;
  document.documentElement.toggleAttribute('data-strip', strip);
}
check();
addEventListener('resize', check);
