import { createRequire } from 'node:module';
import path from 'node:path';
import kuromoji from 'kuromoji';
import { setTokenizerLoader } from '../../shared/jpKorean.js';

const require = createRequire(import.meta.url);

setTokenizerLoader(
  () =>
    new Promise((resolve, reject) => {
      const pkgPath = require.resolve('kuromoji/package.json');
      const dicPath = path.join(path.dirname(pkgPath), 'dict');
      kuromoji.builder({ dicPath }).build((err, tokenizer) => {
        if (err) reject(err);
        else resolve(tokenizer);
      });
    })
);

export * from '../../shared/jpKorean.js';
