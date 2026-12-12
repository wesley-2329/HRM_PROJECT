// Loss-of-pay suggestion from attendance. Pure function.
// A working day (not a weekend day, not a holiday) between joining and today with no clock-in and
// no approved leave counts as unpaid absence. HR reviews the suggestion before applying it.

const pad = (n) => String(n).padStart(2, '0');

const suggestLop = ({ month, today, joined, weekendDays = [0, 6], holidays = [], punchDates = [], leaves = [] }) => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const holidaySet = new Set(holidays.map(h => (typeof h === 'string' ? h : h.date)));
  const punched = new Set(punchDates);
  const onLeave = (d) => leaves.some(l => l.start <= d && d <= (l.end || l.start));
  const joinDate = joined ? String(joined).slice(0, 10) : '';
  const result = { workingDays: 0, present: 0, leave: 0, holidays: 0, absentDates: [], counted: 0 };
  for (let day = 1; day <= last; day++) {
    const d = `${y}-${pad(m)}-${pad(day)}`;
    const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    if (weekendDays.includes(dow)) continue;
    if (holidaySet.has(d)) { result.holidays++; continue; }
    result.workingDays++;
    if ((joinDate && d < joinDate) || d > today) continue; // before joining (pay is pro-rated elsewhere) or not yet happened
    result.counted++;
    if (punched.has(d)) result.present++;
    else if (onLeave(d)) result.leave++;
    else result.absentDates.push(d);
  }
  result.lopDays = result.absentDates.length;
  return result;
};

module.exports = { suggestLop };
