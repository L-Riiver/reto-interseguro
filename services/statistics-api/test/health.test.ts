import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp, serviceName } from '../src/app.ts';

describe('GET /health', () => {
  it('responde que el servicio está vivo', async () => {
    const response = await request(createApp()).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', service: serviceName });
  });
});
