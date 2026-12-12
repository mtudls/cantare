// Local civil days. Polish calendar, with separate dates for liturgy and custom.
export function season(date, bethlehem = false, end = "0202") {
  if (!Number.isFinite(date.getTime())) return '';
  const year = date.getFullYear() - (date.getMonth() < 6 ? 1 : 0);
  const dec25 = new Date(year, 11, 25);
  const advent = new Date(year, 11, 25 - (dec25.getDay() || 7) - 21);
  const baptism = new Date(year + 1, 0, 6 + 7 - new Date(year + 1, 0, 6).getDay());
  if (date < advent || date >= new Date(year + 1, 1, 3)) return bethlehem ? 'Betlejem' : '';
  if (date < new Date(year, 11, 24, 16)) return 'Adwent';
  const day = (date.getMonth()+1)*100 + date.getDate();
  if (day === 1224) return 'Wieczór wigilijny';
  if (day >= 1225 || day === 101) return 'Oktawa Narodzenia Pańskiego';
  if (day === 106) return 'Objawienie Pańskie';
  if (date.toDateString() === baptism.toDateString()) return 'Chrzest Pański';
  if(date>baptism && end==='baptism')return bethlehem?'Betlejem':'';
  return date > baptism ? 'Polska tradycja kolędowania' : 'Boże Narodzenie';
}

// NOAA fractional-year approximation. Angles returned in degrees.
export function sun(time) {
  const year = time.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  const minutes = (time - start) / 60000;
  const g = 2*Math.PI*(time-start-43200000)/(Date.UTC(year+1,0,1)-start);
  const {sin, cos} = Math;
  const eq = 229.18*(.000075+.001868*cos(g)-.032077*sin(g)-.014615*cos(2*g)-.040849*sin(2*g));
  const dec = .006918-.399912*cos(g)+.070257*sin(g)-.006758*cos(2*g)+.000907*sin(2*g)-.002697*cos(3*g)+.00148*sin(3*g);
  return [(720-((minutes%1440)+eq)/4)%360-180, dec*180/Math.PI];
}

// Public lights are selected manually on a 1° grid. No device position.
export function cell(lon,lat) {
  return Math.min(179, Math.max(0,Math.floor(lat+90)))*360 +
    Math.floor((((lon+180)%360)+360)%360);
}
export function center(id) { return [id%360-179.5, Math.floor(id/360)-89.5]; }
