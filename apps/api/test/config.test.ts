import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/config.js';

const env = {
  DATABASE_URL: 'postgresql://aforo_app:s3cr3t-value@db:5432/aforo',
  CACHE_URL: 'redis://:s3cr3t-value@cache:6379',
  PUBLIC_ORIGIN: 'https://aforo.example/',
};

describe('loadConfig', () => {
  it('aplica valores por defecto', () => {
    expect(loadConfig(env)).toMatchObject({ NODE_ENV: 'development', PORT: 3000 });
  });
  it('indica qué variable falta', () => {
    expect(() => loadConfig({ CACHE_URL: env.CACHE_URL })).toThrow('DATABASE_URL');
  });
  it('no filtra el valor recibido en el error', () => {
    const bad = { ...env, DATABASE_URL: 'mysql://root:s3cr3t-value@db/aforo' };
    expect(() => loadConfig(bad)).toThrow(/^(?!.*s3cr3t-value)[^]*DATABASE_URL/);
  });
  it('rechaza secretos de ejemplo en producción', () => {
    const placeholder = {
      ...env,
      NODE_ENV: 'production',
      CACHE_URL: 'redis://:change-me@cache:6379',
    };
    expect(() => loadConfig(placeholder)).toThrow('CACHE_URL conserva un secreto de ejemplo');
  });
  it('exige https en producción, salvo en localhost', () => {
    const production = { ...env, NODE_ENV: 'production' };
    expect(loadConfig(production).PUBLIC_ORIGIN).toBe('https://aforo.example');
    expect(() => loadConfig({ ...production, PUBLIC_ORIGIN: 'http://aforo.example' })).toThrow(
      'https',
    );
    expect(
      loadConfig({ ...production, PUBLIC_ORIGIN: 'http://localhost:8080' }).PUBLIC_ORIGIN,
    ).toBe('http://localhost:8080');
  });
});
