import { randomUUID } from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import { SignJWT, exportSPKI, generateKeyPair } from 'jose';
import type { CryptoKey } from 'jose';
import request from 'supertest';
import type { Response } from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, serviceName } from '../src/app.ts';
import type { Config } from '../src/config.ts';

// Integración HTTP de statistics-api sobre createApp. Cubre los contratos de
// docs/especificacion.md (2.4, 2.5 y 2.5.1) y docs/decisiones.md (D8, D10, D11 y
// D14). Los límites de matrices y dimensión ya los prueban test/limits.test.ts.

const PATH = '/api/v1/statistics';

let privateKey: CryptoKey;
let foreignPrivateKey: CryptoKey;
let publicKeyPem: string;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256', { modulusLength: 2048 });
  const foreign = await generateKeyPair('RS256', { modulusLength: 2048 });
  privateKey = pair.privateKey;
  foreignPrivateKey = foreign.privateKey;
  publicKeyPem = await exportSPKI(pair.publicKey);
});

// El middleware de request id escribe un log JSON por petición; se silencia.
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

function buildApp(overrides: Partial<Config> = {}) {
  return createApp({
    port: 3000,
    diagonalTolerance: 1e-9,
    jwtPublicKey: publicKeyPem,
    allowedOrigins: [],
    maxDimension: 250,
    maxMatrices: 20,
    bodyLimitMb: 8,
    ...overrides,
  });
}

interface TokenOptions {
  issuer?: string;
  audience?: string | string[];
  /** null omite el claim. */
  subject?: string | null;
  /** Segundos desde epoch; null omite el claim. */
  expiresAt?: number | null;
  key?: CryptoKey;
}

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/** Firma un JWT RS256 con los valores del contrato; cada opción permite romper uno. */
async function signToken(options: TokenOptions = {}): Promise<string> {
  const jwt = new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuedAt()
    .setJti(randomUUID())
    .setIssuer(options.issuer ?? 'matrix-api')
    .setAudience(options.audience ?? 'statistics-api');
  if (options.subject !== null) jwt.setSubject(options.subject ?? 'demo');
  if (options.expiresAt !== null) jwt.setExpirationTime(options.expiresAt ?? nowSeconds() + 900);
  return jwt.sign(options.key ?? privateKey);
}

/** Token de usuario del contrato 2.5.1: audiencia para ambas APIs. */
const userToken = () =>
  signToken({ audience: ['matrix-api', 'statistics-api'], subject: 'demo' });

/** Token de servicio del contrato 2.5.1: Go hacia Node, 60 s. */
const serviceToken = () =>
  signToken({ audience: 'statistics-api', subject: 'matrix-api', expiresAt: nowSeconds() + 60 });

const base64url = (value: object): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

const validBody = {
  matrices: [
    {
      name: 'Q',
      values: [
        [0.6, -0.8],
        [0.8, 0.6],
      ],
    },
    {
      name: 'R',
      values: [
        [5, 0],
        [0, 0],
      ],
    },
  ],
};

/** POST a la ruta protegida con el token y el cuerpo ya serializado como JSON. */
function postJson(
  app: ReturnType<typeof buildApp>,
  token: string | undefined,
  body: unknown,
): Promise<Response> {
  const req = request(app).post(PATH).set('Content-Type', 'application/json');
  if (token !== undefined) req.set('Authorization', `Bearer ${token}`);
  return Promise.resolve(req.send(typeof body === 'string' ? body : JSON.stringify(body)));
}

/** Comprueba la forma RFC 9457 que todo error debe tener (D10). */
function expectProblem(response: Response, status: number): void {
  expect(response.status).toBe(status);
  expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect(response.body).toMatchObject({
    type: 'about:blank',
    title: STATUS_CODES[status],
    status,
    instance: PATH,
  });
  expect(typeof response.body.detail).toBe('string');
  // Nunca pistas internas al cliente.
  expect(response.text).not.toMatch(/stack|node_modules|\.ts:\d+/i);
}

describe('POST /api/v1/statistics: contrato feliz', () => {
  const expectedKeys = {
    top: ['anyDiagonal', 'byMatrix', 'diagonalMatrices', 'global'],
    global: ['average', 'count', 'max', 'min', 'sum'],
    matrix: ['average', 'columns', 'isDiagonal', 'max', 'min', 'name', 'rows', 'sum'],
  };

  const tokens: [string, () => Promise<string>][] = [
    ['de usuario (aud matrix-api y statistics-api)', userToken],
    ['de servicio (aud statistics-api, sub matrix-api)', serviceToken],
  ];

  it.each(tokens)('responde 200 con la estructura exacta con un token %s', async (_label, makeToken) => {
    // ROUTE-001
    // Arrange
    const app = buildApp();
    const token = await makeToken();

    // Act
    const response = await postJson(app, token, validBody);

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^application\/json/);
    expect(Object.keys(response.body).sort()).toEqual(expectedKeys.top);
    expect(Object.keys(response.body.global).sort()).toEqual(expectedKeys.global);
    for (const matrix of response.body.byMatrix) {
      expect(Object.keys(matrix).sort()).toEqual(expectedKeys.matrix);
    }
  });

  it('devuelve las estadísticas del ejemplo de la especificación', async () => {
    // ROUTE-001
    // Arrange: Q ortogonal y R diagonal, como las que envía matrix-api.
    const app = buildApp();
    const token = await userToken();

    // Act
    const { body } = await postJson(app, token, validBody);

    // Assert
    expect(body.global).toMatchObject({ count: 8, max: 5, min: -0.8 });
    expect(body.global.sum).toBeCloseTo(6.2, 12);
    expect(body.global.average).toBeCloseTo(0.775, 12);
    expect(body.byMatrix.map((m: { name: string }) => m.name)).toEqual(['Q', 'R']);
    expect(body.byMatrix[0]).toMatchObject({ rows: 2, columns: 2, isDiagonal: false });
    expect(body.byMatrix[1]).toMatchObject({
      rows: 2,
      columns: 2,
      max: 5,
      min: 0,
      sum: 5,
      average: 1.25,
      isDiagonal: true,
    });
    expect(body.anyDiagonal).toBe(true);
    expect(body.diagonalMatrices).toEqual(['R']);
  });

  it('con una sola matriz no diagonal informa anyDiagonal falso y lista vacía', async () => {
    // ROUTE-001
    // Arrange
    const app = buildApp();
    const token = await userToken();
    const body = { matrices: [{ name: 'rotated', values: [[1, 2], [3, 4]] }] };

    // Act
    const response = await postJson(app, token, body);

    // Assert
    expect(response.status).toBe(200);
    expect(response.body.anyDiagonal).toBe(false);
    expect(response.body.diagonalMatrices).toEqual([]);
  });

  it('acepta application/json con parámetros como charset', async () => {
    // ROUTE-001
    // Arrange
    const app = buildApp();
    const token = await userToken();

    // Act
    const response = await request(app)
      .post(PATH)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json; charset=utf-8')
      .send(JSON.stringify(validBody));

    // Assert
    expect(response.status).toBe(200);
  });

  it('devuelve X-Request-Id y reutiliza el recibido', async () => {
    // ROUTE-001
    // Arrange
    const app = buildApp();
    const token = await userToken();

    // Act
    const response = await request(app)
      .post(PATH)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .set('X-Request-Id', 'trazado-desde-go-123')
      .send(JSON.stringify(validBody));

    // Assert
    expect(response.headers['x-request-id']).toBe('trazado-desde-go-123');
  });
});

describe('POST /api/v1/statistics: autenticación JWT RS256', () => {
  function expectUnauthorized(response: Response): void {
    expectProblem(response, 401);
    expect(response.headers['www-authenticate']).toBe('Bearer');
  }

  it('responde 401 sin cabecera Authorization', async () => {
    // ROUTE-002
    // Arrange
    const app = buildApp();

    // Act
    const response = await postJson(app, undefined, validBody);

    // Assert
    expectUnauthorized(response);
  });

  it('responde 401 con un esquema distinto de Bearer', async () => {
    // ROUTE-002
    // Arrange
    const app = buildApp();

    // Act
    const response = await request(app)
      .post(PATH)
      .set('Authorization', 'Basic ZGVtbzpkZW1v')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(validBody));

    // Assert
    expectUnauthorized(response);
  });

  it('responde 401 con un texto que no es un JWT', async () => {
    // ROUTE-002
    // Arrange
    const app = buildApp();

    // Act
    const response = await postJson(app, 'abc.def.ghi', validBody);

    // Assert
    expectUnauthorized(response);
  });

  it('responde 401 con un token vencido hace más de 30 s', async () => {
    // ROUTE-002
    // Arrange
    const app = buildApp();
    const token = await signToken({ expiresAt: nowSeconds() - 60 });

    // Act
    const response = await postJson(app, token, validBody);

    // Assert
    expectUnauthorized(response);
  });

  it('acepta un token vencido hace menos de 30 s por la tolerancia de reloj', async () => {
    // ROUTE-002
    // Arrange
    const app = buildApp();
    const token = await signToken({ expiresAt: nowSeconds() - 10 });

    // Act
    const response = await postJson(app, token, validBody);

    // Assert
    expect(response.status).toBe(200);
  });

  it('responde 401 con un token sin exp', async () => {
    // ROUTE-002
    // Arrange: exp es obligatorio.
    const app = buildApp();
    const token = await signToken({ expiresAt: null });

    // Act
    const response = await postJson(app, token, validBody);

    // Assert
    expectUnauthorized(response);
  });

  it('responde 401 con algoritmo none', async () => {
    // ROUTE-002
    // Arrange
    const app = buildApp();
    const payload = {
      iss: 'matrix-api',
      aud: 'statistics-api',
      sub: 'demo',
      exp: nowSeconds() + 900,
    };
    const token = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url(payload)}.`;

    // Act
    const response = await postJson(app, token, validBody);

    // Assert
    expectUnauthorized(response);
  });

  it('responde 401 con HS256, también si el secreto es la clave pública', async () => {
    // ROUTE-002
    // Arrange: el ataque clásico firma HS256 usando la clave pública como secreto.
    const app = buildApp();
    const secrets = [
      new TextEncoder().encode('un-secreto-compartido-de-al-menos-32-bytes'),
      new TextEncoder().encode(publicKeyPem),
    ];

    for (const secret of secrets) {
      const token = await new SignJWT({})
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setIssuer('matrix-api')
        .setAudience('statistics-api')
        .setSubject('demo')
        .setExpirationTime(nowSeconds() + 900)
        .sign(secret);

      // Act
      const response = await postJson(app, token, validBody);

      // Assert
      expectUnauthorized(response);
    }
  });

  it('responde 401 con la firma de otra clave RSA', async () => {
    // ROUTE-002
    // Arrange
    const app = buildApp();
    const token = await signToken({ key: foreignPrivateKey });

    // Act
    const response = await postJson(app, token, validBody);

    // Assert
    expectUnauthorized(response);
  });

  it('responde 401 con iss incorrecto', async () => {
    // ROUTE-002
    // Arrange
    const app = buildApp();
    const token = await signToken({ issuer: 'otro-emisor' });

    // Act
    const response = await postJson(app, token, validBody);

    // Assert
    expectUnauthorized(response);
  });

  it('responde 401 si aud no incluye statistics-api, sea texto o lista', async () => {
    // ROUTE-002
    // Arrange
    const app = buildApp();
    const audiences: (string | string[])[] = ['matrix-api', ['matrix-api'], 'otra-api'];

    for (const audience of audiences) {
      const token = await signToken({ audience });

      // Act
      const response = await postJson(app, token, validBody);

      // Assert
      expectUnauthorized(response);
    }
  });
});

describe('POST /api/v1/statistics: validación y errores RFC 9457', () => {
  it('responde 415 si el Content-Type no es application/json', async () => {
    // ROUTE-003
    // Arrange
    const app = buildApp();
    const token = await userToken();

    // Act
    const response = await request(app)
      .post(PATH)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'text/plain')
      .send(JSON.stringify(validBody));

    // Assert
    expectProblem(response, 415);
  });

  it('responde 415 si no hay Content-Type', async () => {
    // ROUTE-003
    // Arrange
    const app = buildApp();
    const token = await userToken();

    // Act
    const response = await request(app).post(PATH).set('Authorization', `Bearer ${token}`).send();

    // Assert
    expectProblem(response, 415);
  });

  it('responde 415 para un tipo que solo empieza igual, como application/json-patch+json', async () => {
    // ROUTE-003
    // Arrange: D10 exige igualdad exacta del tipo, no un prefijo.
    const app = buildApp();
    const token = await userToken();

    // Act
    const response = await request(app)
      .post(PATH)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json-patch+json')
      .send(JSON.stringify(validBody));

    // Assert
    expectProblem(response, 415);
  });

  const malformed: [string, string][] = [
    ['JSON truncado', '{"matrices": ['],
    ['JSON con contenido sobrante', `${JSON.stringify(validBody)} basura`],
    ['JSON con un cierre sobrante', `${JSON.stringify(validBody)}]`],
    ['dos objetos seguidos', `${JSON.stringify(validBody)}${JSON.stringify(validBody)}`],
    ['un texto suelto', '"hola"'],
  ];

  it.each(malformed)('responde 400 con %s', async (_label, body) => {
    // ROUTE-003
    // Arrange
    const app = buildApp();
    const token = await userToken();

    // Act
    const response = await postJson(app, token, body);

    // Assert
    expectProblem(response, 400);
  });

  const invalid: [string, unknown][] = [
    ['matriz vacía', { matrices: [{ name: 'A', values: [] }] }],
    ['fila vacía', { matrices: [{ name: 'A', values: [[]] }] }],
    ['filas dentadas', { matrices: [{ name: 'A', values: [[1, 2], [3]] }] }],
    ['null en una celda', { matrices: [{ name: 'A', values: [[1, null], [3, 4]] }] }],
    ['texto en una celda', { matrices: [{ name: 'A', values: [[1, '2'], [3, 4]] }] }],
    ['matriz sin nombre', { matrices: [{ values: [[1]] }] }],
    ['lista de matrices vacía', { matrices: [] }],
    ['cuerpo sin matrices', {}],
  ];

  const unknownFields: [string, unknown][] = [
    ['campo desconocido en la raíz', { matrices: [{ name: 'A', values: [[1]] }], extra: true }],
    ['campo desconocido en una matriz', { matrices: [{ name: 'A', values: [[1]], extra: 1 }] }],
    ['campo desconocido con null', { matrices: [{ name: 'A', values: [[1]] }], extra: null }],
  ];

  it.each(unknownFields)('responde 400 con detalle por campo ante %s', async (_label, body) => {
    // ROUTE-003, D4, D5 y D10: igual que Go, un campo desconocido es 400
    // Arrange
    const app = buildApp();
    const token = await userToken();

    // Act
    const response = await postJson(app, token, body);

    // Assert
    expectProblem(response, 400);
    expect(response.body.errors.length).toBeGreaterThan(0);
  });

  it.each(invalid)('responde 422 con detalle por campo ante %s', async (_label, body) => {
    // ROUTE-003
    // Arrange
    const app = buildApp();
    const token = await userToken();

    // Act
    const response = await postJson(app, token, body);

    // Assert
    expectProblem(response, 422);
    expect(Array.isArray(response.body.errors)).toBe(true);
    expect(response.body.errors.length).toBeGreaterThan(0);
    for (const error of response.body.errors) {
      expect(typeof error.path).toBe('string');
      expect(typeof error.message).toBe('string');
    }
  });

  const overflow: [string, unknown][] = [
    ['una matriz', { matrices: [{ name: 'A', values: [[1.7e308, 1.7e308]] }] }],
    [
      'la suma global entre matrices',
      {
        matrices: [
          { name: 'A', values: [[1e308]] },
          { name: 'B', values: [[1e308]] },
        ],
      },
    ],
  ];

  it.each(overflow)('responde 422 si la suma desborda float64 en %s', async (_label, body) => {
    // ROUTE-003
    // Arrange
    const app = buildApp();
    const token = await userToken();

    // Act
    const response = await postJson(app, token, body);

    // Assert
    expectProblem(response, 422);
    expect(response.body.detail).toContain('desborda');
  });

  it('responde 413 si el cuerpo supera BODY_LIMIT_MB', async () => {
    // ROUTE-003
    // Arrange: límite de 1 MB y una fila de 200 000 números de unos 12 bytes cada uno.
    const app = buildApp({ bodyLimitMb: 1 });
    const token = await userToken();
    const body = { matrices: [{ name: 'A', values: [Array(200_000).fill(1.123456789)] }] };

    // Act
    const response = await postJson(app, token, body);

    // Assert
    expect(JSON.stringify(body).length).toBeGreaterThan(1024 * 1024);
    expectProblem(response, 413);
  });

  it('responde 404 con problem+json en una ruta que no existe', async () => {
    // ROUTE-003
    // Arrange
    const app = buildApp();

    // Act
    const response = await request(app).get('/api/v1/nada');

    // Assert
    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body).toMatchObject({ type: 'about:blank', title: 'Not Found', status: 404 });
  });
});

describe('Endpoints públicos', () => {
  it('GET /health responde 200 sin token', async () => {
    // ROUTE-004
    // Arrange
    const app = buildApp();

    // Act
    const response = await request(app).get('/health');

    // Assert
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', service: serviceName });
  });

  it('GET /ready responde 200 sin token', async () => {
    // ROUTE-004
    // Arrange
    const app = buildApp();

    // Act
    const response = await request(app).get('/ready');

    // Assert
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ready', service: serviceName });
  });

  it('el preflight OPTIONS de un origen permitido responde 204 sin token', async () => {
    // ROUTE-004
    // Arrange
    const app = buildApp({ allowedOrigins: ['http://localhost:5173'] });

    // Act
    const response = await request(app)
      .options(PATH)
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');

    // Assert
    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.headers['access-control-expose-headers']).toContain('X-Request-Id');
    expect(response.headers['access-control-expose-headers']).toContain('Retry-After');
  });
});
