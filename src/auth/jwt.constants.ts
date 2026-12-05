const LEGACY_JWT_SECRET_FALLBACK = 'MYTHERA_A_SUPER_SECRET_KEY_12345!';

export function getJwtSecret(): string {
  const fromEnv = process.env.JWT_SECRET?.trim();
  return fromEnv || LEGACY_JWT_SECRET_FALLBACK;
}
