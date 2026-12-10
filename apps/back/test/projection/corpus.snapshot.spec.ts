import { describe, expect, it } from 'vitest';
import { projectionSchema } from '@rdlc-designer/contracts';
import { TrueFormatProjectionAdapter } from '../../src/infrastructure/rdlc/TrueFormatProjectionAdapter.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { loadCorpus } from '../golden/fixtures.js';

describe('Proyección del corpus', () => {
  it.each(loadCorpus())('$name no cambia y cumple su contrato', async ({ name, xml }) => {
    const projection = new TrueFormatProjectionAdapter().project({
      sessionId: 'corpus',
      filePath: name,
      document: new TrueFormatXmlAdapter().parse(xml),
      version: 1,
    });

    expect(() => projectionSchema.parse(projection)).not.toThrow();
    await expect(`${JSON.stringify(projection, null, 2)}\n`).toMatchFileSnapshot(
      `__snapshots__/${name.replace(/\.rdlc$/, '')}.json`,
    );
  });
});
