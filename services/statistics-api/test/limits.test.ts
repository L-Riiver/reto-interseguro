import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { createStatisticsBodySchema } from '../src/statistics/schema.ts';

const square = (size: number): number[][] =>
  Array.from({ length: size }, () => Array.from({ length: size }, () => 1));

const body = (count: number, size: number) => ({
  matrices: Array.from({ length: count }, (_, i) => ({ name: `m${i}`, values: square(size) })),
});

describe('límites de entrada configurables', () => {
  const schema = createStatisticsBodySchema({ maxMatrices: 3, maxDimension: 150 });

  it('acepta una matriz mayor que los 100x100 antiguos mientras no pase el máximo', () => {
    expect(schema.safeParse(body(1, 150)).success).toBe(true);
  });

  it('rechaza filas o columnas por encima del máximo configurado', () => {
    const result = schema.safeParse(body(1, 151));

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('Máximo 150');
  });

  it('rechaza más matrices que el máximo configurado', () => {
    const result = schema.safeParse(body(4, 2));

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('Máximo 3 matrices');
  });
});

describe('loadConfig: límites', () => {
  const env = { JWT_PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----\nx\n-----END PUBLIC KEY-----' };

  it('usa 250, 20 y 8 MB por defecto', () => {
    const config = loadConfig(env);

    expect([config.maxDimension, config.maxMatrices, config.bodyLimitMb]).toEqual([250, 20, 8]);
  });

  it('lee los límites del entorno', () => {
    const config = loadConfig({ ...env, MAX_DIMENSION: '400', MAX_MATRICES: '5', BODY_LIMIT_MB: '16' });

    expect([config.maxDimension, config.maxMatrices, config.bodyLimitMb]).toEqual([400, 5, 16]);
  });

  it('rechaza valores que no son enteros positivos', () => {
    expect(() => loadConfig({ ...env, MAX_DIMENSION: '0' })).toThrow('MAX_DIMENSION');
    expect(() => loadConfig({ ...env, MAX_MATRICES: 'abc' })).toThrow('MAX_MATRICES');
  });
});
