import { importSPKI, jwtVerify } from 'jose';
import type { CryptoKey } from 'jose';
import type { RequestHandler, Response } from 'express';
import { buildProblem, sendProblem } from '../errors.ts';

const JWT_ALGORITHM = 'RS256';
const JWT_ISSUER = 'matrix-api';
const JWT_AUDIENCE = 'statistics-api';
const CLOCK_TOLERANCE_SECONDS = 30;

function extractBearerToken(authorization: string): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match?.[1];
}

function sendUnauthorized(res: Response, instance: string, detail: string): void {
  res.setHeader('WWW-Authenticate', 'Bearer');
  sendProblem(res, buildProblem(401, detail, instance));
}

/**
 * Middleware que exige un JWT RS256 válido en Authorization: Bearer <token>.
 * Importa la clave pública de forma perezosa y la reutiliza entre peticiones para
 * mantener síncrono a createApp y evitar rechazos no manejados si nadie llama la ruta.
 *
 * @param publicKeyPem Clave pública RSA en formato PEM SPKI.
 */
export function createAuthMiddleware(publicKeyPem: string): RequestHandler {
  let keyPromise: Promise<CryptoKey> | undefined;

  const getPublicKey = (): Promise<CryptoKey> => {
    keyPromise ??= importSPKI(publicKeyPem, JWT_ALGORITHM);
    return keyPromise;
  };

  return async (req, res, next) => {
    const instance = `${req.baseUrl}${req.path}`;
    const authHeader = req.header('authorization');
    if (authHeader === undefined || authHeader.trim() === '') {
      sendUnauthorized(res, instance, 'Token ausente');
      return;
    }

    const token = extractBearerToken(authHeader);
    if (token === undefined) {
      sendUnauthorized(res, instance, 'Token inválido o vencido');
      return;
    }

    const key = await getPublicKey();
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: [JWT_ALGORITHM],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        requiredClaims: ['exp', 'sub'],
      });
      if (typeof payload.sub !== 'string' || payload.sub.trim() === '') {
        sendUnauthorized(res, instance, 'Token inválido o vencido');
        return;
      }
      res.locals.subject = payload.sub;
    } catch {
      // No se expone el motivo interno de jose para no dar pistas sobre la validación.
      sendUnauthorized(res, instance, 'Token inválido o vencido');
      return;
    }

    next();
  };
}
