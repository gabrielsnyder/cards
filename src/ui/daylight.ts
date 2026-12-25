/** The light on the table follows the clock: low sun, open day, lamplight, night. */
export type Light = 'morning' | 'day' | 'evening' | 'night';

export function lightAt(hour: number): Light {
  if (hour >= 5 && hour < 10) return 'morning';
  if (hour >= 10 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

let on = true;
const apply = (): void => {
  document.documentElement.dataset.light = on ? lightAt(new Date().getHours()) : 'day';
};
export function setDaylight(enabled: boolean): void {
  on = enabled;
  apply();
}
setInterval(apply, 60_000);
document.addEventListener('visibilitychange', () => !document.hidden && apply());
