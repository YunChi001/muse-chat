import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { useSettings, type GlassMode } from '../store/settings';
import { useUI, toast } from '../store/ui';
import { Switch, Tap } from '../components/ui';
import { IBack, ICheck, IPlus } from '../components/Icons';
import { getTheme } from '../themes/themes';
import { BACKGROUNDS, bgName, CUSTOM_BG_ID, gradientCss, type BgItem } from '../glass/backgrounds';
import { DEFAULT_TUNE, EXTRA_KEYS, formatTune, MAIN_KEYS, TUNE_LABELS, TUNE_RANGES, type TuneKey } from '../glass/tune';
import { pickFiles, resizeImage } from '../lib/util';
import { refractionSupported } from '../glass/engine';

/** 参考 93347「毛玻璃页面模型」：上面是透过玻璃看背景的预览卡片，下面是同样是磨砂玻璃的调节面板 */
export function GlassStudio() {
  const [tab, setTab] = useState<'bg' | 'param'>('param');
  const theme = useSettings((s) => s.theme);
  const bgId = useSettings((s) => s.bgId);
  const t = getTheme(theme);
  return (
    <div className="page gs-page">
      <div className="page-header gs-header">
        <Tap className="circle-btn" scale={0.88} onClick={() => useUI.getState().pop()} aria-label="返回">
          <IBack />
        </Tap>
        <h2>毛玻璃工坊</h2>
        <Tap className="circle-btn" scale={0.88} onClick={() => setTab((x) => (x === 'bg' ? 'param' : 'bg'))} aria-label="切换面板">
          <span style={{ fontSize: 20, letterSpacing: 1, lineHeight: 1 }}>···</span>
        </Tap>
      </div>
      <div className="gs-preview">
        <div className="gs-card">
          <div className="gs-k">天气 · 许昌</div>
          <div className="gs-big">
            <b>18°</b>
            <span>晴间多云</span>
          </div>
          <div className="gs-row">
            <span>最高 23°</span>
            <span>最低 11°</span>
            <span>湿度 46%</span>
            <span>东南风 2 级</span>
          </div>
        </div>
        <div className="gs-card">
          <div className="gs-k">今日日程</div>
          <div className="gs-title">下午两场考试</div>
          <div className="gs-sub">14:30 软件工程导论 · C508</div>
          <div className="gs-sub">16:20 离散数学 · B302</div>
        </div>
        <div className="gs-card gs-chips">
          <span className="chip">毛玻璃好不好看</span>
          <span className="chip">光看模糊</span>
          <span className="chip on">光看边光</span>
        </div>
      </div>

      <div className="gs-sheet sheet-like">
        <div className="gs-tabs">
          <button className={tab === 'bg' ? 'on' : ''} onClick={() => setTab('bg')}>
            背景
          </button>
          <button className={tab === 'param' ? 'on' : ''} onClick={() => setTab('param')}>
            参数
          </button>
          <span className="gs-cur">当前：{bgName(bgId, t.name)}</span>
        </div>
        <div className="gs-body">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
              {tab === 'param' ? <ParamTab /> : <BgTab />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function GsRange({ k }: { k: TuneKey }) {
  const v = useSettings((s) => s.glassTune[k]);
  const [lo, hi, step] = TUNE_RANGES[k];
  const p = ((v - lo) / (hi - lo)) * 100;
  return (
    <>
      <label className="gs-l" htmlFor={`gs-${k}`}>
        {TUNE_LABELS[k]}
      </label>
      <input
        id={`gs-${k}`}
        className="gs-range"
        type="range"
        min={lo}
        max={hi}
        step={step}
        value={v}
        style={{ ['--p' as any]: `${p}%` }}
        onChange={(e) => {
          const tune = useSettings.getState().glassTune;
          useSettings.getState().set({ glassTune: { ...tune, [k]: Number(e.target.value) } });
        }}
      />
      <span className="gs-v">{formatTune(k, v)}</span>
    </>
  );
}

function ParamTab() {
  const rimAdaptive = useSettings((s) => s.rimAdaptive);
  const glass = useSettings((s) => s.glass);
  const resolved = typeof document !== 'undefined' ? document.documentElement.dataset.glass : 'full';
  const refract = useSettings((s) => s.glassTune.refract);
  return (
    <div>
      <div className="gs-grid">
        {MAIN_KEYS.map((k) => (
          <GsRange key={k} k={k} />
        ))}
        <Tap
          className="gs-reset"
          scale={0.94}
          onClick={() => {
            useSettings.getState().set({ glassTune: { ...DEFAULT_TUNE }, rimAdaptive: true });
            toast('已恢复默认玻璃参数');
          }}
        >
          恢复默认
        </Tap>
        {EXTRA_KEYS.map((k) => (
          <GsRange key={k} k={k} />
        ))}
      </div>
      {refract > 0 && (resolved !== 'full' || !refractionSupported()) && (
        <p className="gs-hint">{!refractionSupported() ? '当前浏览器不支持折射滤镜，已自动关闭（Android 应用内可用）。' : '折射只在“全玻璃”档生效（轻量档为保证流畅会关闭）。'}</p>
      )}
      <div className="gs-opt">
        <div>
          <b>边光自适应</b>
          <small>边缘光随背景各处明暗变化：暗处更亮、亮处收敛</small>
        </div>
        <Switch on={rimAdaptive} onChange={(v) => useSettings.getState().set({ rimAdaptive: v })} />
      </div>
      <div className="gs-opt">
        <div>
          <b>玻璃质感</b>
          <small>自动：安卓默认轻量（只有标题栏/输入栏/弹层实时模糊）</small>
        </div>
        <div className="gs-seg">
          {(
            [
              ['auto', '自动'],
              ['full', '全玻璃'],
              ['lite', '轻量'],
              ['off', '关闭'],
            ] as [GlassMode, string][]
          ).map(([k, l]) => (
            <button key={k} className={glass === k ? 'on' : ''} onClick={() => useSettings.getState().set({ glass: k })}>
              {l}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const tileBg = (b: BgItem) => (b.kind === 'gradient' && b.grad ? gradientCss(b.grad) : `url(${b.src}) center / cover`);

function BgTab() {
  const bgId = useSettings((s) => s.bgId);
  const bgImage = useSettings((s) => s.bgImage);
  const bgDim = useSettings((s) => s.bgDim);
  const bgBlur = useSettings((s) => s.bgBlur);
  const theme = getTheme(useSettings((s) => s.theme));
  const pick = (id: string) => useSettings.getState().set({ bgId: id });
  const groups: BgItem['group'][] = ['新背景', '渐变', '主题照片'];
  return (
    <div className="gs-bg">
      <div className="gs-tiles">
        <BgTile on={!bgId} label="跟随主题" style={{ background: theme.photo ? `${theme.veil}, url(${theme.photo}) center / cover` : theme.vars['--bg'] }} onClick={() => pick('')} />
        <BgTile
          on={bgId === CUSTOM_BG_ID}
          label="相册"
          style={bgImage ? { background: `url(${bgImage}) center / cover` } : undefined}
          onClick={async () => {
            const [f] = await pickFiles('image/*');
            if (!f) {
              if (bgImage) pick(CUSTOM_BG_ID);
              return;
            }
            try {
              useSettings.getState().set({ bgImage: await resizeImage(f, 1600, 0.85), bgId: CUSTOM_BG_ID });
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        >
          {!bgImage && <IPlus style={{ width: 22, height: 22 }} />}
        </BgTile>
      </div>
      {groups.map((g) => (
        <div key={g}>
          <div className="gs-group">{g}</div>
          <div className="gs-tiles">
            {BACKGROUNDS.filter((b) => b.group === g).map((b) => (
              <BgTile key={b.id} on={bgId === b.id} label={b.name} style={{ background: tileBg(b) }} onClick={() => pick(b.id)} />
            ))}
          </div>
        </div>
      ))}
      {bgId && (
        <div className="gs-grid gs-grid-bg">
          <label className="gs-l">暗化</label>
          <input className="gs-range" type="range" min={0} max={0.8} step={0.02} value={bgDim} style={{ ['--p' as any]: `${(bgDim / 0.8) * 100}%` }} onChange={(e) => useSettings.getState().set({ bgDim: Number(e.target.value) })} />
          <span className="gs-v">{Math.round(bgDim * 100)}%</span>
          <label className="gs-l">虚化</label>
          <input className="gs-range" type="range" min={0} max={30} step={1} value={bgBlur} style={{ ['--p' as any]: `${(bgBlur / 30) * 100}%` }} onChange={(e) => useSettings.getState().set({ bgBlur: Number(e.target.value) })} />
          <span className="gs-v">{bgBlur}px</span>
        </div>
      )}
    </div>
  );
}

function BgTile({ on, label, style, onClick, children }: { on: boolean; label: string; style?: React.CSSProperties; onClick: () => void; children?: React.ReactNode }) {
  return (
    <motion.button className={`gs-tile ${on ? 'on' : ''}`} whileTap={{ scale: 0.94 }} onClick={onClick} aria-pressed={on}>
      <span className="gs-thumb" style={style}>
        {children}
        {on && (
          <span className="gs-check">
            <ICheck />
          </span>
        )}
      </span>
      <span className="gs-name">{label}</span>
    </motion.button>
  );
}
