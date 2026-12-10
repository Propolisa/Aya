// How the Data workspace writes readings and grades.
export const GRADE_CLASS = { clean: 'text-good', fixed: 'text-good', flagged: 'text-weak', excluded: 'text-fail', unreadable: 'text-fail' };
// a reading in two or three significant digits
export const formatReading = (v) => (v >= 100 ? Math.round(v).toString() : v >= 10 ? v.toFixed(1) : v.toFixed(2));
