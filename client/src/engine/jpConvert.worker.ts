import kuromoji from 'kuromoji/build/kuromoji.js';
import {
  convertLinesToKaraoke,
  parseLrcOrText,
  setTokenizerLoader,
} from '@shared/jpKorean';
import type { JpConvertRequest, JpConvertResponse } from './jpConvert';

let dicPath = '';

setTokenizerLoader(
  () =>
    new Promise((resolve, reject) => {
      kuromoji.builder({ dicPath }).build((err, tokenizer) => {
        if (err) reject(new Error('일본어 사전을 내려받지 못했습니다. 인터넷 연결을 확인해 주세요.'));
        else resolve(tokenizer);
      });
    })
);

self.onmessage = async (event: MessageEvent<JpConvertRequest>) => {
  const req = event.data;
  dicPath = req.dicPath;
  let reply: JpConvertResponse;
  try {
    const items = req.lines ?? parseLrcOrText(req.rawText ?? '', req.duration);
    if (items.length === 0) throw new Error('변환할 가사 데이터가 없습니다.');
    const lines = await convertLinesToKaraoke(items, { longVowelMode: req.longVowelMode });
    reply = { id: req.id, lines };
  } catch (err) {
    reply = { id: req.id, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(reply);
};
