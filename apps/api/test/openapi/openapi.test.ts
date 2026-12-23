import { expect, it } from 'vitest';
import { buildDocument } from './document.js';

it('docs/openapi.json está al día (para regenerarlo: vitest run openapi -u)', async () => {
  await expect(`${JSON.stringify(buildDocument(), null, 2)}\n`).toMatchFileSnapshot(
    '../../../../docs/openapi.json',
  );
});
