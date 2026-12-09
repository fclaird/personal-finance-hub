/** True only when the header is `Bearer <token>` and the token matches exactly. */
export function bearerMatches(authorization: string | null, expected: string | undefined): boolean {
  if (!expected) return false;
  const prefix = "Bearer ";
  if (!authorization || !authorization.startsWith(prefix)) return false;
  const got = authorization.slice(prefix.length).trim();
  if (got.length !== expected.length || got.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
