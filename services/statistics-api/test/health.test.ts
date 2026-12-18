import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp, serviceName } from '../src/app.ts';
import type { Config } from '../src/config.ts';

// La clave pública solo se importa al verificar un token; /health no la usa.
const config: Config = {
  port: 3000,
  diagonalTolerance: 1e-9,
  jwtPublicKey: '-----BEGIN PUBLIC KEY-----\nsin-uso\n-----END PUBLIC KEY-----',
  allowedOrigins: [],
  maxDimension: 250,
  maxMatrices: 20,
  bodyLimitMb: 8,
};

describe('GET /health', () => {
  it('responde que el servicio está vivo', async () => {
    const response = await request(createApp(config)).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', service: serviceName });
  });
});
