import { Router } from 'express';
import { searchLrclib } from '../../shared/lyricSearch.js';
import type { LyricLine } from '../../shared/types.js';
import {
  convertLinesToKaraoke,
  parseLrcOrText,
  type LongVowelMode,
} from '../services/jpKorean.js';
import { applyWebFuriganaToLines } from '../services/webFurigana.js';

export const lyricsRouter = Router();

lyricsRouter.get('/lyrics/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (!q) {
    res.status(400).json({ error: '검색어(q)를 입력해 주세요.' });
    return;
  }

  try {
    const results = await searchLrclib(q, Number(req.query.duration ?? 0), {
      'User-Agent': 'UtaKanaStudio/1.0 (https://localhost)',
      Accept: 'application/json',
    });
    res.json({ results });
  } catch (err) {
    res.status(502).json({
      error: `인터넷 가사 검색에 실패했습니다: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

lyricsRouter.post('/jp/convert', async (req, res) => {
  try {
    const body = req.body as {
      rawText?: string;
      duration?: number;
      longVowelMode?: LongVowelMode;
      title?: string;
      artist?: string;
      useWebFurigana?: boolean;
      lines?: Array<{
        id?: string;
        startTime: number;
        endTime: number;
        jpText: string;
        koTranslation?: string;
        slot?: 0 | 1 | 2;
      }>;
    };

    const longVowelMode: LongVowelMode = body.longVowelMode === 'dash' ? 'dash' : 'vowel';
    const duration = Number(body.duration) > 0 ? Number(body.duration) : 240;

    let items = body.lines;
    if (!items && typeof body.rawText === 'string') {
      const parsed = parseLrcOrText(body.rawText, duration);
      items = parsed.map((p) => ({
        startTime: p.startTime,
        endTime: p.endTime,
        jpText: p.jpText,
      }));
    }

    if (!items || items.length === 0) {
      res.status(400).json({ error: '변환할 가사 데이터가 없습니다.' });
      return;
    }

    const rawLines = await convertLinesToKaraoke(items, { longVowelMode });
    const hasKanji = rawLines.some((l) => /[\u4E00-\u9FFF々]/.test(l.jpText || ''));
    if (body.useWebFurigana !== false && hasKanji) {
      const enriched = await applyWebFuriganaToLines(rawLines, {
        title: typeof body.title === 'string' ? body.title : undefined,
        artist: typeof body.artist === 'string' ? body.artist : undefined,
        longVowelMode,
      });
      res.json({ lines: enriched.lines, furiganaSource: enriched.furiganaSource });
      return;
    }

    res.json({ lines: rawLines });
  } catch (err) {
    res.status(500).json({
      error: `일본어 가사 변환 실패: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

lyricsRouter.post('/jp/web-furigana', async (req, res) => {
  try {
    const body = req.body as {
      lines?: LyricLine[];
      title?: string;
      artist?: string;
      longVowelMode?: LongVowelMode;
    };

    if (!Array.isArray(body.lines) || body.lines.length === 0) {
      res.status(400).json({ error: '후리가나를 매칭할 가사 데이터가 없습니다.' });
      return;
    }

    const longVowelMode: LongVowelMode = body.longVowelMode === 'dash' ? 'dash' : 'vowel';
    const enriched = await applyWebFuriganaToLines(body.lines, {
      title: typeof body.title === 'string' ? body.title : undefined,
      artist: typeof body.artist === 'string' ? body.artist : undefined,
      longVowelMode,
    });
    res.json({ lines: enriched.lines, furiganaSource: enriched.furiganaSource });
  } catch (err) {
    res.status(500).json({
      error: `웹 후리가나 매칭 실패: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});
