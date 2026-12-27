// Sample courses for the front page and for trying the planner.
// The names, AU and prerequisites are real. The class times and index numbers are made up.
const SAMPLE_COURSES = (() => {
  const week = (1 << 14) - 2;
  const slot = (kind, d, hour, hours) => ({ kind, d, s: hour * 60, e: (hour + hours) * 60 - 10, w: week, c: week, v: '' });
  const course = (code, name, au, cat, lecture, kind, indexes, need = [], bde = false) => ({
    code, name, au, cat, bde, not: [], note: '',
    need: need.length ? [need.map((c) => ({ code: c, together: false }))] : [],
    idx: Object.entries(indexes).map(([no, [d, hour, hours]]) => ({
      no,
      slots: [...(lecture ? [slot('LEC', ...lecture)] : []), slot(kind, d, hour, hours)],
    })),
  });
  return [
    course('SC2001', 'Algorithm Design & Analysis', 3, 'core', [0, 10.5, 2], 'TUT', { 10211: [0, 9.5, 1], 10214: [3, 13.5, 1], 10217: [4, 10.5, 1] }, ['SC1007', 'MH1812']),
    course('SC2003', 'Object Oriented Design & Programming', 2, 'core', [1, 10.5, 2], 'LAB', { 10223: [0, 13.5, 2], 10226: [3, 14.5, 2], 10228: [1, 8.5, 2] }),
    course('SC2005', 'Operating Systems', 3, 'core', [2, 10.5, 2], 'LAB', { 10241: [0, 14.5, 2], 10242: [0, 13.5, 2], 10243: [4, 8.5, 2], 10244: [1, 13.5, 2] }, ['SC1006', 'SC1007']),
    course('SC2103', 'Digital Systems Design', 3, 'core', [3, 10.5, 2], 'LAB', { 10253: [2, 13.5, 2], 10256: [2, 14.5, 2] }, ['SC1005']),
    course('CC0006', 'Sustainability: Society, Economy & Environment', 3, 'cc', null, 'TUT', { 82034: [2, 16.5, 2], 82037: [3, 8.5, 2], 82041: [3, 13.5, 2] }),
    course('LK5001', 'Korean Language Level 1', 3, 'bde', null, 'TUT', { 85011: [0, 15.5, 3], 85012: [1, 14.5, 3], 85015: [4, 11.5, 3] }, [], true),
  ];
})();
if (typeof module !== 'undefined') module.exports = { SAMPLE_COURSES };
