/** Configuración del servicio, leída solo de variables de entorno. */
export interface Config {
  /** Tolerancia relativa para decidir si una matriz es diagonal. */
  diagonalTolerance: number;
}

/** Tolerancia por defecto: suficiente para el ruido de punto flotante de una QR. */
export const DEFAULT_DIAGONAL_TOLERANCE = 1e-9;

/**
 * Lee la configuración del entorno. Falla al arrancar si el valor es inválido,
 * para no servir resultados con una tolerancia absurda sin que nadie se entere.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const raw = env.DIAGONAL_TOLERANCE;
  if (raw === undefined || raw.trim() === '') {
    return { diagonalTolerance: DEFAULT_DIAGONAL_TOLERANCE };
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('DIAGONAL_TOLERANCE debe ser un número positivo');
  }
  return { diagonalTolerance: value };
}
