const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/**
 * @param {number} seconds  How long ago something happened.
 * @returns {string}  That time in its largest whole unit, such as `3 d`; `now` under a minute.
 */
export function age(seconds) {
  if (seconds < MINUTE) {
    return "now";
  }
  if (seconds < HOUR) {
    return `${String(Math.floor(seconds / MINUTE))} min`;
  }
  if (seconds < DAY) {
    return `${String(Math.floor(seconds / HOUR))} h`;
  }
  if (seconds < 2 * MONTH) {
    return `${String(Math.floor(seconds / DAY))} d`;
  }
  if (seconds < 2 * YEAR) {
    return `${String(Math.floor(seconds / MONTH))} mo`;
  }
  return `${String(Math.floor(seconds / YEAR))} y`;
}
