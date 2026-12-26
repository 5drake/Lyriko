import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Eye, EyeOff, Loader2 } from 'lucide-react';
import type {
  AiConfigPublic,
  AiProvider,
  KaraokeProject,
  SmartTranslateResult,
  TranslationCandidate,
} from '@shared/types';
import {
  applyAiJsonResponse,
  getAiConfig,
  runAiPostProcess,
  saveAiConfig,
  translateLyricsFree,
  translateLyricsSmart,
} from '../api';

type TranslateMode = 'smart' | 'paste' | 'api';

interface LyricsTranslationCardProps {
  project: KaraokeProject;
  workerConnected: boolean;
  onUpdateProject: (updater: (prev: KaraokeProject) => KaraokeProject) => void;
}

export function LyricsTranslationCard({
  project,
  workerConnected,
  onUpdateProject,
}: LyricsTranslationCardProps) {
  const [mode, setMode] = useState<TranslateMode>(workerConnected ? 'smart' : 'paste');
  const [busy, setBusy] = useState(false);
  const [busyKind, setBusyKind] = useState<'smart' | 'free' | 'other'>('other');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastResult, setLastResult] = useState<SmartTranslateResult | null>(null);

  // Paste mode states
  const [copiedSource, setCopiedSource] = useState(false);
  const [pastedText, setPastedText] = useState('');

  // API mode states
  const [config, setConfig] = useState<AiConfigPublic | null>(null);
  const [provider, setProvider] = useState<AiProvider>('gemini');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');

  useEffect(() => {
    setLastResult(null);
    setStatusMsg('');
    setErrorMsg('');
  }, [project.id]);

  useEffect(() => {
    if (!workerConnected) return;
    getAiConfig()
      .then((cfg) => {
        setConfig(cfg);
        setProvider(cfg.provider);
        setModel(cfg.model);
        setBaseUrl(cfg.baseUrl);
      })
      .catch(() => {});
  }, [workerConnected]);

  const totalCount = project.lines.length;
  const translatedCount = useMemo(
    () =>
      project.lines.filter((l) => Boolean(l.koTranslation && l.koTranslation.trim())).length,
    [project.lines]
  );

  const handleSmartTranslate = async () => {
    if (project.lines.length === 0) {
      setErrorMsg('먼저 일본어 가사를 넣어 주세요.');
      return;
    }
    setBusy(true);
    setBusyKind('smart');
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await translateLyricsSmart({
        title: project.title,
        artist: project.artist,
        youtubeVideoId: project.youtubeVideoId,
        lines: project.lines,
      });
      onUpdateProject((prev) => ({
        ...prev,
        lines: res.lines,
        settings: { ...prev.settings, showTranslation: true },
      }));
      setLastResult(res);
      if (res.sourceType === 'machine-fallback') {
        setStatusMsg(
          `웹 번역을 찾지 못해 ${res.fallbackFilled}/${res.totalLines}소절을 자동 번역으로 채웠습니다.`
        );
      } else if (res.fallbackFilled > 0) {
        setStatusMsg(
          `${res.matchedFromWeb}/${res.totalLines}소절은 찾은 번역으로, ${res.fallbackFilled}소절은 자동 번역으로 채웠습니다.`
        );
      } else {
        setStatusMsg(`${res.matchedFromWeb}/${res.totalLines}소절에 번역을 넣었습니다.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setBusyKind('other');
    }
  };

  const handleApplyCandidate = (cand: TranslationCandidate) => {
    onUpdateProject((prev) => ({
      ...prev,
      lines: prev.lines.map((line, i) => ({
        ...line,
        koTranslation: cand.translations[i] || line.koTranslation || '',
      })),
      settings: { ...prev.settings, showTranslation: true },
    }));
    setLastResult((prev) =>
      prev
        ? {
            ...prev,
            sourceType: cand.sourceType,
            sourceLabel: cand.sourceLabel,
            sourceUrl: cand.sourceUrl,
            matchedFromWeb: cand.matchedCount,
            fallbackFilled: 0,
          }
        : null
    );
    setStatusMsg(`${cand.matchedCount}/${cand.totalCount}소절을 고른 번역으로 바꿨습니다.`);
  };

  const handleFreeTranslate = async () => {
    if (project.lines.length === 0) {
      setErrorMsg('먼저 일본어 가사를 넣어 주세요.');
      return;
    }
    setBusy(true);
    setBusyKind('free');
    setErrorMsg('');
    setStatusMsg('');
    try {
      const updated = await translateLyricsFree(project.lines);
      onUpdateProject((prev) => ({
        ...prev,
        lines: updated,
        settings: { ...prev.settings, showTranslation: true },
      }));
      setLastResult(null);
      const count = updated.filter((l) => l.koTranslation.trim()).length;
      setStatusMsg(`${count}/${updated.length}소절을 자동 번역으로 바꿨습니다.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setBusyKind('other');
    }
  };

  const handleCopySourceLines = async () => {
    if (project.lines.length === 0) return;
    const header =
      `아래 일본어 노래 가사 ${project.lines.length}줄을 같은 번호 순서대로 자연스러운 한국어로 번역해 주세요 (${project.title || '미상'}):\n\n`;
    const body = project.lines.map((l, idx) => `${idx + 1}. ${l.jpText}`).join('\n');
    await navigator.clipboard.writeText(header + body);
    setCopiedSource(true);
    setTimeout(() => setCopiedSource(false), 1800);
  };

  const handleApplyPastedTranslation = async () => {
    const raw = pastedText.trim();
    if (!raw || project.lines.length === 0) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      if (raw.startsWith('{') || raw.startsWith('[') || raw.includes('"koTranslation"')) {
        const updated = await applyAiJsonResponse(project.lines, raw);
        onUpdateProject((prev) => ({
          ...prev,
          lines: updated,
          settings: { ...prev.settings, showTranslation: true },
        }));
        setStatusMsg('붙여넣은 번역을 넣었습니다.');
      } else {
        const parsedLines = raw
          .split(/\r?\n/)
          .map((line) =>
            line
              .replace(/^(?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/, '')
              .replace(/^\s*(?:#?\d+[.)\]:·]\s*)/, '')
              .trim()
          )
          .filter((line) => line.length > 0);

        if (parsedLines.length === 0) {
          throw new Error('적용할 한국어 번역 줄을 찾지 못했습니다.');
        }

        onUpdateProject((prev) => ({
          ...prev,
          lines: prev.lines.map((line, i) =>
            i < parsedLines.length
              ? { ...line, koTranslation: parsedLines[i] }
              : line
          ),
          settings: { ...prev.settings, showTranslation: true },
        }));
        const applied = Math.min(project.lines.length, parsedLines.length);
        setStatusMsg(`${applied}/${project.lines.length}소절에 번역을 넣었습니다.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveConfig = async () => {
    setErrorMsg('');
    try {
      const updated = await saveAiConfig({
        provider,
        ...(apiKeyInput ? { apiKey: apiKeyInput } : {}),
        model,
        baseUrl,
      });
      setConfig(updated);
      setApiKeyInput('');
      setStatusMsg('AI 설정을 저장했습니다.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleApiTranslate = async () => {
    if (project.lines.length === 0) {
      setErrorMsg('먼저 일본어 가사를 넣어 주세요.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      if (apiKeyInput) {
        const saved = await saveAiConfig({ provider, apiKey: apiKeyInput, model, baseUrl });
        setConfig(saved);
        setApiKeyInput('');
      }
      const updated = await runAiPostProcess({
        title: project.title,
        artist: project.artist,
        lines: project.lines,
        options: {
          fixRuby: false,
          naturalKoPron: false,
          translateKo: true,
          smartSegment: false,
        },
        provider,
        ...(apiKeyInput ? { apiKey: apiKeyInput } : {}),
        model,
        baseUrl,
      });
      onUpdateProject((prev) => ({
        ...prev,
        lines: updated,
        settings: { ...prev.settings, showTranslation: true },
      }));
      setStatusMsg(`${updated.length}소절을 AI로 번역했습니다.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const sourceLabel =
    lastResult?.sourceType === 'machine-fallback' ? '자동 번역' : lastResult?.sourceLabel;
  return (
    <section className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-xs tabular-nums text-slate-300">
          {translatedCount}/{totalCount}소절 번역됨
        </span>
        <button
          type="button"
          onClick={() =>
            onUpdateProject((p) => ({
              ...p,
              settings: { ...p.settings, showTranslation: !p.settings.showTranslation },
            }))
          }
          className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold border transition ${
            project.settings.showTranslation
              ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
              : 'border-white/[0.08] bg-black/30 text-slate-400 hover:text-slate-200'
          }`}
          title="화면에 번역 표시"
        >
          {project.settings.showTranslation ? (
            <>
              <Eye className="h-3 w-3" />
              표시
            </>
          ) : (
            <>
              <EyeOff className="h-3 w-3" />
              숨김
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/35 p-0.5 border border-white/[0.06]">
        {(
          [
            ['smart', '웹 번역'],
            ['paste', '직접 붙여넣기'],
            ['api', 'AI 번역'],
          ] as Array<[TranslateMode, string]>
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            disabled={busy}
            onClick={() => {
              setMode(val);
              setErrorMsg('');
            }}
            className={`rounded-md py-1 text-[11px] font-semibold transition ${
              mode === val
                ? 'bg-sky-500/15 text-sky-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {!workerConnected && mode !== 'paste' && (
        <p className="text-xs text-amber-300">로컬 워커를 켜야 쓸 수 있습니다.</p>
      )}

      {mode === 'smart' && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => void handleSmartTranslate()}
            disabled={!workerConnected || busy || project.lines.length === 0}
            className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.08] py-2 text-[11px] font-semibold text-white hover:bg-white/[0.14] disabled:opacity-40 transition"
          >
            {busy && busyKind === 'smart' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {busy && busyKind === 'smart' ? '웹 번역 찾는 중...' : '웹 번역 가져오기'}
          </button>

          {project.lines.length > 0 && (
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={!workerConnected || busy}
                onClick={() => void handleFreeTranslate()}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-md border border-white/[0.08] bg-black/30 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-40 transition"
                title="모든 소절을 자동 번역으로 바꿉니다"
              >
                {busy && busyKind === 'free' && <Loader2 className="h-3 w-3 animate-spin" />}
                자동 번역
              </button>

              {translatedCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onUpdateProject((prev) => ({
                      ...prev,
                      lines: prev.lines.map((l) => ({ ...l, koTranslation: '' })),
                    }));
                    setLastResult(null);
                    setStatusMsg('번역을 모두 지웠습니다.');
                  }}
                  className="flex-1 rounded-md border border-white/[0.08] bg-black/30 px-2 py-1 text-[11px] text-slate-400 hover:text-rose-400 disabled:opacity-40 transition"
                >
                  번역 지우기
                </button>
              )}
            </div>
          )}

          {lastResult && (
            <div className="rounded-lg border border-white/[0.08] bg-black/30 p-2 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-1.5">
                <span className="min-w-0 truncate text-slate-200 font-medium" title={sourceLabel}>
                  {sourceLabel}
                </span>
                {lastResult.sourceUrl && (
                  <a
                    href={lastResult.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 inline-flex items-center gap-0.5 text-sky-400 hover:text-sky-300"
                    title="번역 출처 열기"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {lastResult.candidates.length > 1 && (
                <div className="pt-1.5 border-t border-white/[0.06] space-y-1">
                  <div className="text-slate-400 font-medium">번역 고르기</div>
                  <div className="flex flex-wrap gap-1">
                    {lastResult.candidates.map((cand) => {
                      const active = cand.sourceUrl === lastResult.sourceUrl;
                      return (
                        <button
                          key={cand.sourceUrl}
                          type="button"
                          onClick={() => handleApplyCandidate(cand)}
                          className={`rounded-md border px-1.5 py-0.5 text-[11px] transition ${
                            active
                              ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                              : 'border-white/[0.08] bg-black/35 text-slate-300 hover:border-white/[0.18] hover:text-white'
                          }`}
                        >
                          {cand.sourceLabel} ({cand.matchedCount}/{cand.totalCount})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {mode === 'paste' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs text-slate-400">한 줄에 한 소절씩</span>
            <button
              type="button"
              disabled={project.lines.length === 0}
              onClick={() => void handleCopySourceLines()}
              className="shrink-0 rounded-md border border-white/[0.08] bg-black/30 px-2 py-0.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.08] disabled:opacity-40 transition"
            >
              {copiedSource ? '복사됨' : '원문 복사'}
            </button>
          </div>

          <textarea
            rows={4}
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            aria-label="번역"
            placeholder={`1. 아픔의 수만큼\n2. 그것은 나의 정맥을 지나`}
            className="w-full rounded-lg border border-white/[0.08] bg-black/35 p-2 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />

          <button
            type="button"
            disabled={busy || !pastedText.trim() || project.lines.length === 0}
            onClick={() => void handleApplyPastedTranslation()}
            className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.08] py-2 text-[11px] font-semibold text-white hover:bg-white/[0.14] disabled:opacity-40 transition"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            번역 넣기
          </button>
        </div>
      )}

      {mode === 'api' && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-black/35 p-0.5 border border-white/[0.06]">
            {(
              [
                ['gemini', 'Gemini'],
                ['openai', 'OpenAI / Ollama'],
              ] as Array<[AiProvider, string]>
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setProvider(val)}
                className={`rounded-md py-1 text-[11px] font-semibold transition ${
                  provider === val
                    ? 'bg-sky-500/15 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span className="shrink-0">API 키</span>
              <span className="truncate">
                {config?.hasApiKey
                  ? `저장된 키 ${config.maskedKey}`
                  : provider === 'openai'
                  ? 'Ollama는 필요 없음'
                  : ''}
              </span>
            </div>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              aria-label="API 키"
              placeholder={config?.hasApiKey ? '새 키로 바꾸기' : 'AIza... 또는 sk-...'}
              className="w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
            {provider === 'openai' && (
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                aria-label="API 주소"
                placeholder="https://api.openai.com/v1"
                className="w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1.5 text-[11px] text-slate-100 focus:border-sky-400/60 focus:outline-none"
              />
            )}
            <div className="flex gap-1.5">
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                aria-label="모델 이름"
                placeholder="gemini-2.5-flash"
                className="flex-1 min-w-0 rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1.5 text-[11px] text-slate-100 focus:border-sky-400/60 focus:outline-none"
              />
              <button
                type="button"
                disabled={!workerConnected}
                onClick={() => void handleSaveConfig()}
                className="shrink-0 rounded-lg border border-white/[0.08] bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/[0.1] transition"
              >
                저장
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={!workerConnected || busy || project.lines.length === 0}
            onClick={() => void handleApiTranslate()}
            className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.08] py-2 text-[11px] font-semibold text-white hover:bg-white/[0.14] disabled:opacity-40 transition"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            AI로 번역
          </button>
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="text-xs text-rose-300">
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p role="status" className="text-xs text-slate-300">
          {statusMsg}
        </p>
      )}
    </section>
  );
}
