/** Express 5 forwards rejected promises to the error handler; this adds input helpers. */
export const toInt = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
};

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
