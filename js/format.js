// Gemeinsame Anzeige-Formate (deutsch)
export const fmtInt = (n) => Math.round(n || 0).toLocaleString('de-DE');
export const fmtKg = (n) => `${(Math.round((n || 0) * 10) / 10).toLocaleString('de-DE')} kg`;
export function fmtHours(sec) {
  const m = Math.round((sec || 0) / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
export const fmtDay = (d) => new Date(d).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtDayLong = (d) => new Date(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtTime = (d) => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
