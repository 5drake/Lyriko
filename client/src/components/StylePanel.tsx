import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { AudioLines, Film, Image, LayoutTemplate, Loader2, Plus, Type, X } from 'lucide-react';
import {
  DEFAULT_RENDER_SETTINGS,
  type BackgroundLoopStyle,
  type KaraokeProject,
  type RenderSettings,
  type VisualizerStyle,
  type WipeStyle,
} from '@shared/types';
import { addBackgroundFile } from '../api';
import {
  BASE_STYLES,
  discardsEdits,
  isVideoFileName,
  loadMyStyles,
  loadStartStyleId,
  matchesStyle,
  pickStyleSettings,
  saveMyStyles,
  saveStartStyleId,
  styleSignature,
  untouchedSettings,
  usesBackgroundFile,
  type StageStyle,
} from '../services/styles';
import { StyleThumb } from './StyleThumb';
import '../style-panel.css';

type Section = 'theme' | 'text' | 'background' | 'effects';

const SECTIONS: Array<{ id: Section; label: string; icon: typeof Type }> = [
  { id: 'theme', label: '테마', icon: LayoutTemplate },
  { id: 'text', label: '글자', icon: Type },
  { id: 'background', label: '배경', icon: Image },
  { id: 'effects', label: '효과', icon: AudioLines },
];

const LOOPS: Array<[BackgroundLoopStyle, string]> = [
  ['cd-spin', '회전 CD'],
  ['aurora-wave', '오로라'],
  ['neon-rings', '네온 링'],
  ['classic-bokeh', '빛망울'],
];

const VISUALIZERS: Array<[VisualizerStyle, string]> = [
  ['cd-radial', '둥근 파형'],
  ['bottom-bars', '아래 막대'],
  ['mirror-wave', '대칭 막대'],
  ['silk-ribbon', '물결'],
  ['floating-dots', '점'],
  ['dual-ring', '겹친 원'],
];

const PALETTES: Array<{ name: string; stops: [string, string, string] }> = [
  { name: '딥 오션', stops: ['#0A343B', '#112A4A', '#1B193D'] },
  { name: '사쿠라 밤', stops: ['#3B132B', '#2A1843', '#151B3A'] },
  { name: '오로라 민트', stops: ['#06202B', '#0D3B49', '#1B1642'] },
  { name: '웜 앰버', stops: ['#241712', '#2F2019', '#151A28'] },
];

function luminance(hex: string): number {
  const raw = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(raw)) return 128;
  const channel = (at: number) => parseInt(raw.slice(at, at + 2), 16);
  return 0.299 * channel(0) + 0.587 * channel(2) + 0.114 * channel(4);
}

// The two wipes keep the sung colour in different fields, so it moves along when switching.
function wipePatch(s: RenderSettings, wipeStyle: WipeStyle): Partial<RenderSettings> {
  const usable = (hex: string) => luminance(hex) > 45 && luminance(hex) < 235;
  if (wipeStyle === 'fill-wipe') {
    const accent =
      luminance(s.highlightTextColor) < 230
        ? s.highlightTextColor
        : usable(s.highlightStrokeColor)
        ? s.highlightStrokeColor
        : '#38BDF8';
    return {
      wipeStyle,
      highlightTextColor: accent,
      highlightStrokeColor: s.baseStrokeColor || '#0A101D',
    };
  }
  const accent = usable(s.highlightStrokeColor)
    ? s.highlightStrokeColor
    : luminance(s.highlightTextColor) < 230
    ? s.highlightTextColor
    : '#0068E8';
  return { wipeStyle, highlightTextColor: '#FFFFFF', highlightStrokeColor: accent };
}

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="deco-switch"
      onClick={() => onChange(!checked)}
    />
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<[T, string]>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="deco-choice" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

function Slider({
  label,
  value,
  text,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  text: string;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
}) {
  return (
    <label className="deco-slider">
      {label}
      <output>{text}</output>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function Card({
  label,
  selected,
  onClick,
  onPreview,
  children,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
  onPreview?: (showing: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="deco-card"
      aria-pressed={selected}
      onClick={onClick}
      onMouseEnter={() => onPreview?.(true)}
      onMouseLeave={() => onPreview?.(false)}
      onFocus={(e) => {
        if (e.currentTarget.matches(':focus-visible')) onPreview?.(true);
      }}
      onBlur={() => onPreview?.(false)}
    >
      {children}
      {label}
    </button>
  );
}

export interface StylePreview {
  name: string;
  settings: Partial<RenderSettings>;
}

interface StylePanelProps {
  project: KaraokeProject;
  backgroundImage: HTMLImageElement | null;
  onUpdateProject: (updater: (prev: KaraokeProject) => KaraokeProject) => void;
  onBackgroundLoaded: (
    kind: 'image' | 'video',
    fileId: string,
    originalName: string,
    url: string,
    keepBgType?: boolean
  ) => void;
  onPreview: (preview: StylePreview | null) => void;
}

export function StylePanel({
  project,
  backgroundImage,
  onUpdateProject,
  onBackgroundLoaded,
  onPreview,
}: StylePanelProps) {
  const s = project.settings;
  const [section, setSection] = useState<Section | null>(null);
  const [myStyles, setMyStyles] = useState(loadMyStyles);
  const [startStyleId, setStartStyleId] = useState(loadStartStyleId);
  const [naming, setNaming] = useState(false);
  const [styleName, setStyleName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [replaced, setReplaced] = useState<{
    settings: RenderSettings;
    now: string;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const coverRef = useRef<HTMLInputElement | null>(null);

  const allStyles = [...BASE_STYLES, ...myStyles];
  const currentStyle = allStyles.find((style) => style.id === s.presetId);
  const edited = !currentStyle || !matchesStyle(s, currentStyle);
  const isMine = myStyles.some((style) => style.id === s.presetId);
  const isLoop = s.bgType === 'gradient';
  const usesFile = usesBackgroundFile(s);
  const usesCover = !isLoop && !usesFile;
  const loop = s.bgLoopStyle ?? 'cd-spin';
  const fileIsVideo = isVideoFileName(s.bgFileName);
  const canRestore = replaced !== null && replaced.now === styleSignature(s);

  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  useEffect(() => {
    onPreviewRef.current(null);
    setError('');
    setNaming(false);
    setConfirmDeleteId('');
  }, [section]);
  useEffect(() => () => onPreviewRef.current(null), []);
  useEffect(() => setReplaced(null), [project.id]);

  const patch = (next: Partial<RenderSettings>) =>
    onUpdateProject((prev) => ({ ...prev, settings: { ...prev.settings, ...next } }));

  const applyStyle = (style: StageStyle) => {
    onPreview(null);
    setNaming(false);
    const next = { ...style.settings, presetId: style.id };
    const now = styleSignature({ ...s, ...next });
    // Trying several styles in a row still leads back to the hand-made look.
    if (canRestore) setReplaced({ ...replaced, now });
    else setReplaced(discardsEdits(s, currentStyle, style) ? { settings: s, now } : null);
    patch(next);
  };

  const storeStyles = (next: StageStyle[]): boolean => {
    if (!saveMyStyles(next)) {
      setError('이 브라우저에 저장할 공간이 없어 스타일을 저장하지 못했습니다.');
      return false;
    }
    setError('');
    setMyStyles(next);
    return true;
  };

  const saveAsNew = () => {
    const name = styleName.trim();
    if (!name) return;
    const style = { id: `my_${Date.now().toString(36)}`, name, settings: pickStyleSettings(s) };
    if (!storeStyles([style, ...myStyles])) return;
    patch({ presetId: style.id });
    setNaming(false);
    setStyleName('');
  };

  const overwrite = () => {
    storeStyles(
      myStyles.map((style) =>
        style.id === s.presetId ? { ...style, settings: pickStyleSettings(s) } : style
      )
    );
  };

  const deleteStyle = (id: string) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setConfirmDeleteId('');
    if (!storeStyles(myStyles.filter((style) => style.id !== id))) return;
    if (startStyleId === id) chooseStartStyle('');
  };

  const chooseStartStyle = (id: string) => {
    setStartStyleId(id);
    saveStartStyleId(id);
  };

  const upload = async (e: ChangeEvent<HTMLInputElement>, asCover: boolean) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const res = await addBackgroundFile(file);
      const isVideo =
        !asCover && (res.mimeType.startsWith('video/') || isVideoFileName(res.originalName));
      onBackgroundLoaded(isVideo ? 'video' : 'image', res.id, res.originalName, res.url, asCover);
    } catch (err) {
      setError(`파일을 넣지 못했습니다: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  const colorInput = (label: string, value: string, onChange: (hex: string) => void) => (
    <label className="deco-color">
      <input type="color" value={value.toLowerCase()} onChange={(e) => onChange(e.target.value)} />
      {label}
    </label>
  );

  const styleCard = (style: StageStyle) => (
    <Card
      key={style.id}
      label={style.name}
      selected={style.id === s.presetId}
      onClick={() => applyStyle(style)}
      onPreview={(showing) => onPreview(showing ? style : null)}
    >
      <StyleThumb settings={{ ...s, ...style.settings }} image={backgroundImage} />
    </Card>
  );

  const themeSection = () => (
    <>
      {canRestore && (
        <div className="deco-note" role="status">
          <p>테마를 바꾸면서 직접 고친 부분이 지워졌습니다.</p>
          <div>
            <button
              type="button"
              className="deco-button"
              onClick={() => {
                const { settings } = replaced;
                patch({
                  ...pickStyleSettings(settings),
                  bgType: settings.bgType,
                  presetId: settings.presetId,
                });
                setReplaced(null);
              }}
            >
              되돌리기
            </button>
          </div>
        </div>
      )}
      {edited && (
        <div className="deco-note">
          <p>
            {currentStyle ? `${currentStyle.name}에서 바꾼 상태입니다.` : '저장하지 않은 모습입니다.'}
          </p>
          {naming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveAsNew();
              }}
            >
              <input
                autoFocus
                value={styleName}
                maxLength={20}
                aria-label="스타일 이름"
                placeholder="스타일 이름"
                onChange={(e) => setStyleName(e.target.value)}
              />
              <button type="submit" className="deco-button deco-primary" disabled={!styleName.trim()}>
                저장
              </button>
            </form>
          ) : (
            <div>
              {currentStyle && (
                <button
                  type="button"
                  className="deco-button"
                  onClick={() => patch(untouchedSettings(currentStyle))}
                >
                  원래대로
                </button>
              )}
              {isMine && (
                <button type="button" className="deco-button" onClick={overwrite}>
                  덮어쓰기
                </button>
              )}
              <button
                type="button"
                className="deco-button deco-primary"
                onClick={() => setNaming(true)}
              >
                {isMine ? '새로 저장' : '내 스타일로 저장'}
              </button>
            </div>
          )}
          {naming && usesFile && <p>배경으로 넣은 파일은 함께 저장되지 않습니다.</p>}
        </div>
      )}

      {myStyles.length > 0 && (
        <>
          <h3>내 스타일</h3>
          <div className="deco-cards">
            {myStyles.map((style) => (
              <div key={style.id} className="deco-mine">
                {styleCard(style)}
                <button
                  type="button"
                  className="deco-delete"
                  aria-label={
                    confirmDeleteId === style.id
                      ? `${style.name} 정말 삭제`
                      : `${style.name} 스타일 삭제`
                  }
                  onBlur={() => setConfirmDeleteId('')}
                  onClick={() => deleteStyle(style.id)}
                >
                  {confirmDeleteId === style.id ? '정말 삭제' : <X />}
                </button>
              </div>
            ))}
          </div>
          <h3>기본 테마</h3>
        </>
      )}
      <div className="deco-cards">{BASE_STYLES.map(styleCard)}</div>

      <label className="deco-field">
        새 곡을 열 때 쓸 스타일
        <select value={startStyleId} onChange={(e) => chooseStartStyle(e.target.value)}>
          <option value="">보던 모습 그대로</option>
          {allStyles.map((style) => (
            <option key={style.id} value={style.id}>
              {style.name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="deco-button"
        onClick={() =>
          patch({
            ...DEFAULT_RENDER_SETTINGS,
            bgFileId: s.bgFileId,
            bgFileName: s.bgFileName,
            albumArtUrl: s.albumArtUrl,
          })
        }
      >
        꾸미기 설정 모두 초기화
      </button>
    </>
  );

  const sungColorKey = s.wipeStyle === 'fill-wipe' ? 'highlightTextColor' : 'highlightStrokeColor';
  const textSection = () => (
    <>
      <div className="deco-layers">
        <div>
          <b>일본어</b>
          <div className="deco-options">
            {colorInput('부르기 전', s.baseTextColor, (hex) => patch({ baseTextColor: hex }))}
            {colorInput('부른 뒤', s[sungColorKey], (hex) => patch({ [sungColorKey]: hex }))}
          </div>
          <div className="deco-options">
            <Choice
              label="부른 부분 표시"
              value={s.wipeStyle}
              options={[
                ['stroke-glow', '테두리가 빛남'],
                ['fill-wipe', '글자가 채워짐'],
              ]}
              onChange={(wipeStyle) => {
                if (wipeStyle !== s.wipeStyle) patch(wipePatch(s, wipeStyle));
              }}
            />
          </div>
        </div>
        <div data-off={!s.showFurigana || undefined}>
          <b>후리가나</b>
          <Switch
            label="후리가나 보이기"
            checked={s.showFurigana}
            onChange={(showFurigana) => patch({ showFurigana })}
          />
        </div>
        <div data-off={!s.showKoPron || undefined}>
          <b>발음</b>
          <Switch
            label="발음 보이기"
            checked={s.showKoPron}
            onChange={(showKoPron) => patch({ showKoPron })}
          />
          {s.showKoPron && (
            <div className="deco-options">
              {colorInput('부른 뒤', s.koPronHighlightColor, (hex) =>
                patch({ koPronHighlightColor: hex })
              )}
              <Choice
                label="발음 위치"
                value={s.koPronPosition}
                options={[
                  ['below', '아래'],
                  ['above', '위'],
                ]}
                onChange={(koPronPosition) => patch({ koPronPosition })}
              />
            </div>
          )}
        </div>
        <div data-off={!s.showTranslation || undefined}>
          <b>번역</b>
          <Switch
            label="번역 보이기"
            checked={s.showTranslation}
            onChange={(showTranslation) => patch({ showTranslation })}
          />
          {s.showTranslation && (
            <div className="deco-options">
              {colorInput('글자 색', s.translationColor, (hex) => patch({ translationColor: hex }))}
            </div>
          )}
        </div>
      </div>
      <Slider
        label="크기"
        value={s.fontScale}
        text={`${Math.round(s.fontScale * 100)}%`}
        min={0.75}
        max={1.3}
        step={0.05}
        onChange={(fontScale) => patch({ fontScale })}
      />
      <h3>배치</h3>
      <div className="deco-line">
        정렬
        <Choice
          label="정렬"
          value={s.lyricAlign ?? 'staggered'}
          options={[
            ['staggered', '좌우 교차'],
            ['center', '가운데'],
          ]}
          onChange={(lyricAlign) => patch({ lyricAlign })}
        />
      </div>
      <div className="deco-line">
        한 화면에
        <Choice
          label="한 화면에 보이는 줄 수"
          value={s.layoutMode}
          options={[
            ['auto', '자동'],
            ['2-line', '2줄'],
            ['3-line', '3줄'],
          ]}
          onChange={(layoutMode) => patch({ layoutMode })}
        />
      </div>
      <div className="deco-line">
        가사 뒤를 어둡게
        <Switch
          label="가사 뒤를 어둡게"
          checked={Boolean(s.lyricBackdrop)}
          onChange={(lyricBackdrop) => patch({ lyricBackdrop })}
        />
      </div>
      <Slider
        label="가사가 먼저 나오는 시간"
        value={s.leadInSeconds}
        text={`${s.leadInSeconds.toFixed(1)}초 전`}
        min={1}
        max={6}
        step={0.5}
        onChange={(leadInSeconds) => patch({ leadInSeconds })}
      />
    </>
  );

  const errorText = error && (
    <p className="deco-error" role="alert">
      {error}
    </p>
  );

  const backgroundSection = () => (
    <>
      <div className="deco-cards">
        {LOOPS.map(([id, label]) => (
          <Card
            key={id}
            label={label}
            selected={isLoop && loop === id}
            onClick={() => patch({ bgType: 'gradient', bgLoopStyle: id })}
          >
            <StyleThumb
              scene="background"
              settings={{ ...s, bgType: 'gradient', bgLoopStyle: id }}
              image={backgroundImage}
            />
          </Card>
        ))}
        {s.albumArtUrl && (
          <Card
            label="앨범 커버"
            selected={usesCover}
            onClick={() => patch({ bgType: 'image', bgFileId: undefined, bgFileName: undefined })}
          >
            <img className="deco-thumb" src={s.albumArtUrl} alt="" />
          </Card>
        )}
        <Card
          label={s.bgFileId ? s.bgFileName || '내 파일' : '내 이미지, 영상'}
          selected={usesFile}
          onClick={() => {
            if (!s.bgFileId) fileRef.current?.click();
            else if (!usesFile) patch({ bgType: fileIsVideo ? 'video' : 'image' });
          }}
        >
          {s.bgFileId && !fileIsVideo && backgroundImage ? (
            <StyleThumb
              scene="background"
              settings={{ ...s, bgType: 'image' }}
              image={backgroundImage}
            />
          ) : (
            <span className="deco-thumb deco-upload">
              {uploading ? (
                <Loader2 className="animate-spin" />
              ) : s.bgFileId ? (
                <Film />
              ) : (
                <Plus />
              )}
            </span>
          )}
        </Card>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        hidden
        onChange={(e) => void upload(e, false)}
      />
      {errorText}

      {isLoop ? (
        <>
          <h3>색</h3>
          <div className="deco-palettes">
            {PALETTES.map(({ name, stops }) => (
              <button
                key={name}
                type="button"
                title={name}
                aria-label={`배경색 ${name}`}
                aria-pressed={stops.join() === s.gradientStops.join().toUpperCase()}
                style={{ background: `linear-gradient(135deg, ${stops.join()})` }}
                onClick={() => patch({ gradientStops: [...stops] })}
              />
            ))}
          </div>
          <div className="deco-options">
            {['왼쪽', '가운데', '오른쪽'].map((label, index) => (
              <span key={label}>
                {colorInput(label, s.gradientStops[index], (hex) => {
                  const stops: [string, string, string] = [...s.gradientStops];
                  stops[index] = hex;
                  patch({ gradientStops: stops });
                })}
              </span>
            ))}
          </div>
          {loop === 'cd-spin' && (
            <>
              <h3>CD 그림</h3>
              <div className="deco-line">
                <span className="deco-file">
                  {s.bgFileName || (s.albumArtUrl ? '앨범 커버' : '기본 무늬')}
                </span>
                {(s.bgFileId || s.albumArtUrl) && (
                  <button
                    type="button"
                    className="deco-button"
                    onClick={() =>
                      patch(
                        s.bgFileId
                          ? { bgFileId: undefined, bgFileName: undefined }
                          : { albumArtUrl: undefined }
                      )
                    }
                  >
                    빼기
                  </button>
                )}
                <button
                  type="button"
                  className="deco-button"
                  disabled={uploading}
                  onClick={() => coverRef.current?.click()}
                >
                  바꾸기
                </button>
              </div>
              <input
                ref={coverRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => void upload(e, true)}
              />
            </>
          )}
        </>
      ) : (
        <>
          <Slider
            label="어둡기"
            value={s.bgDim}
            text={`${Math.round(s.bgDim * 100)}%`}
            min={0}
            max={0.85}
            step={0.05}
            onChange={(bgDim) => patch({ bgDim })}
          />
          <Slider
            label="흐림"
            value={s.bgBlur}
            text={String(s.bgBlur)}
            min={0}
            max={16}
            step={1}
            onChange={(bgBlur) => patch({ bgBlur })}
          />
          {usesFile && (
            <button
              type="button"
              className="deco-button deco-after"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              다른 파일 고르기
            </button>
          )}
        </>
      )}
    </>
  );

  const effectsSection = () => (
    <>
      <div className="deco-line">
        <b>음악 파형</b>
        <Switch
          label="음악 파형 보이기"
          checked={s.showVisualizer}
          onChange={(showVisualizer) => patch({ showVisualizer })}
        />
      </div>
      {s.showVisualizer && (
        <div className="deco-cards">
          {VISUALIZERS.map(([id, label]) => (
            <Card
              key={id}
              label={label}
              selected={(s.visualizerStyle ?? 'cd-radial') === id}
              onClick={() => patch({ visualizerStyle: id })}
            >
              <StyleThumb scene="visualizer" settings={{ ...s, visualizerStyle: id }} />
            </Card>
          ))}
        </div>
      )}
      <div className="deco-layers">
        {isLoop && (
          <div>
            <b>떠다니는 빛</b>
            <Switch
              label="떠다니는 빛 보이기"
              checked={s.showParticles !== false}
              onChange={(showParticles) => patch({ showParticles })}
            />
          </div>
        )}
        <div>
          <b>진행 막대</b>
          <Switch
            label="진행 막대 보이기"
            checked={s.showProgressBar !== false}
            onChange={(showProgressBar) => patch({ showProgressBar })}
          />
        </div>
        <div>
          <b>시작 전 카운트다운</b>
          <Switch
            label="시작 전 카운트다운 보이기"
            checked={s.showCountdown}
            onChange={(showCountdown) => patch({ showCountdown })}
          />
        </div>
      </div>
    </>
  );

  const close = () => {
    railRef.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
    setSection(null);
  };

  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!section) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as Node;
      // Focus falls back to the body when the button just pressed goes away.
      if (e.key === 'Escape' && (target === document.body || rootRef.current?.contains(target))) {
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [section]);

  return (
    <div ref={rootRef} className="deco">
      <nav ref={railRef} className="deco-rail" aria-label="꾸미기" data-tour="sidebar-style">
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-expanded={section === id}
            onClick={() => setSection(section === id ? null : id)}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      {section && (
        <section
          className="deco-panel"
          aria-label={SECTIONS.find(({ id }) => id === section)?.label}
        >
          <header>
            <h2>{SECTIONS.find(({ id }) => id === section)?.label}</h2>
            <button type="button" className="deco-close" aria-label="접기" title="접기" onClick={close}>
              <X />
            </button>
          </header>
          <div key={section} className="deco-scroll">
            {section === 'theme' && themeSection()}
            {section === 'theme' && errorText}
            {section === 'text' && textSection()}
            {section === 'background' && backgroundSection()}
            {section === 'effects' && effectsSection()}
          </div>
        </section>
      )}
    </div>
  );
}
