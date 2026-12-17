/** Configuración del servicio, leída solo de variables de entorno. */
export interface Config {
  /** Puerto TCP en el que escucha el servidor HTTP. */
  port: number;
  /** Tolerancia relativa para decidir si una matriz es diagonal. */
  diagonalTolerance: number;
  /** Clave pública RSA en formato PEM SPKI para verificar los JWT. */
  jwtPublicKey: string;
  /** Orígenes permitidos para CORS, leídos desde ALLOWED_ORIGINS. */
  allowedOrigins: string[];
}

/** Puerto HTTP por defecto cuando PORT no está definido. */
export const DEFAULT_PORT = 3000;

/** Tolerancia por defecto: suficiente para el ruido de punto flotante de una QR. */
export const DEFAULT_DIAGONAL_TOLERANCE = 1e-9;

const PEM_PUBLIC_KEY_HEADER = '-----BEGIN PUBLIC KEY-----';

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_PORT;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error('PORT debe ser un entero entre 1 y 65535');
  }
  return value;
}

function parseDiagonalTolerance(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_DIAGONAL_TOLERANCE;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('DIAGONAL_TOLERANCE debe ser un número positivo');
  }
  return value;
}

function parseJwtPublicKey(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === '') {
    throw new Error('JWT_PUBLIC_KEY es obligatoria');
  }
  // Algunos paneles de despliegue no admiten saltos de línea reales en secretos.
  const pem = raw.replaceAll('\\n', '\n').trim();
  if (!pem.startsWith(PEM_PUBLIC_KEY_HEADER)) {
    throw new Error('JWT_PUBLIC_KEY debe empezar con -----BEGIN PUBLIC KEY-----');
  }
  return pem;
}

function parseAllowedOrigins(raw: string | undefined): string[] {
  if (raw === undefined || raw.trim() === '') {
    return [];
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

/**
 * Lee la configuración del entorno. Falla al arrancar si algún valor es inválido,
 * para no servir resultados con una configuración absurda sin que nadie se entere.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: parsePort(env.PORT),
    diagonalTolerance: parseDiagonalTolerance(env.DIAGONAL_TOLERANCE),
    jwtPublicKey: parseJwtPublicKey(env.JWT_PUBLIC_KEY),
    allowedOrigins: parseAllowedOrigins(env.ALLOWED_ORIGINS),
  };
}
