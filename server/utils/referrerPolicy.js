/** Apply before every guard so static files, redirects and errors share the policy. */
export function noReferrerPolicy(_req, res, next) {
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
}