export type AdoptionAnniversary = {
  date: string;
  daysUntil: number;
  yearsTogether: number;
};

function parseDate(value: string | null | undefined): { year: number; month: number; day: number; epoch: number } | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const epoch = Date.UTC(year, month - 1, day);
  const date = new Date(epoch);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day, epoch };
}

function dateInYear(month: number, day: number, year: number) {
  // A February 29 adoption is observed on February 28 in non-leap years.
  const monthEnd = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const actualDay = Math.min(day, monthEnd);
  const date = `${year}-${String(month).padStart(2, "0")}-${String(actualDay).padStart(2, "0")}`;
  return { date, epoch: Date.UTC(year, month - 1, actualDay) };
}

/** Returns the next adoption anniversary relative to the Seoul calendar date. */
export function nextAdoptionAnniversary(adoptedOn: string | null | undefined, today: string): AdoptionAnniversary | null {
  const adoption = parseDate(adoptedOn);
  const current = parseDate(today);
  if (!adoption || !current || adoption.epoch > current.epoch) return null;

  let year = current.year;
  let next = dateInYear(adoption.month, adoption.day, year);
  if (next.epoch < current.epoch) {
    year += 1;
    next = dateInYear(adoption.month, adoption.day, year);
  }
  return {
    date: next.date,
    daysUntil: Math.round((next.epoch - current.epoch) / 86_400_000),
    yearsTogether: year - adoption.year,
  };
}
