import { useEffect, useState } from 'react';

const relativeTimeFormatter = new Intl.RelativeTimeFormat('id', { numeric: 'auto' });

const formatRelativeTime = (createdAt, now) => {
  const timestamp = Date.parse(createdAt);
  if (!Number.isFinite(timestamp)) return null;

  const elapsedSeconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (elapsedSeconds < 60) return 'baru saja';

  const elapsedMinutes = Math.floor(elapsedSeconds / 60);
  if (elapsedMinutes < 60) return relativeTimeFormatter.format(-elapsedMinutes, 'minute');

  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return relativeTimeFormatter.format(-elapsedHours, 'hour');

  const elapsedDays = Math.floor(elapsedHours / 24);
  if (elapsedDays < 30) return relativeTimeFormatter.format(-elapsedDays, 'day');

  const elapsedMonths = Math.floor(elapsedDays / 30);
  if (elapsedMonths < 12) return relativeTimeFormatter.format(-elapsedMonths, 'month');

  return relativeTimeFormatter.format(-Math.floor(elapsedDays / 365), 'year');
};

export default function TestimonialTimeAgo({ createdAt }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const label = formatRelativeTime(createdAt, now);
  if (!label) return null;

  return <time className="testimonial-time-ago" dateTime={createdAt}>{label}</time>;
}
