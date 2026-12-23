export const titleOf = (item) => item.title || 'Untitled';

export const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function timeAgo(date) {
  const seconds = (new Date(date) - Date.now()) / 1000;
  if (seconds > -60) return 'just now';
  if (seconds > -3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (seconds > -86_400) return relative.format(Math.round(seconds / 3600), 'hour');
  if (seconds > -7 * 86_400) return relative.format(Math.round(seconds / 86_400), 'day');
  return new Date(date).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}
