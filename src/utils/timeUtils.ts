export const formatAge = (ms: number): string => {
  if (ms < 0) ms = 0;
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  if (hr < 24) return remMin ? `${hr}h ${remMin}m` : `${hr}h`;
  const day = Math.floor(hr / 24);
  const remHr = hr % 24;
  if (day < 30) return remHr ? `${day}d ${remHr}h` : `${day}d`;
  // ponytail: flat 30-day months / 12-month years, so "5m 9d" drifts a few days
  // from the calendar. Switch to date arithmetic if exactness ever matters.
  const mon = Math.floor(day / 30);
  const remDay = day % 30;
  if (mon < 12) return remDay ? `${mon}mo ${remDay}d` : `${mon}mo`;
  const yr = Math.floor(mon / 12);
  const remMon = mon % 12;
  return remMon ? `${yr}y ${remMon}mo` : `${yr}y`;
};
