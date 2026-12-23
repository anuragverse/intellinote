import { initials } from '@/lib/format';

export function Avatar({ user, size = 28 }) {
  return (
    <span
      className="avatar"
      style={{ backgroundColor: user.color, width: size, height: size, fontSize: size * 0.4 }}
      title={user.name}
      role="img"
      aria-label={user.name}
    >
      {initials(user.name)}
    </span>
  );
}
