import { motion } from 'framer-motion';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useSettings, type BubbleStyle, type GlassMode } from '../store/settings';
import { useUI, toast } from '../store/ui';
import { PRESETS, getPreset, createProvider, testConnection, toChineseError } from '../providers';
import { THEMES, switchTheme } from '../themes/themes';
import { Avatar, Slider, Switch, Tap, listItem, listStagger } from '../components/ui';
import { IBack, ICheck } from '../components/Icons';
import { AVATAR_PRESETS } from '../lib/avatars';
import { pickFiles, resizeImage, uid } from '../lib/util';
import { db } from '../db';
import type { Sticker } from '../types';
import { exportBackup, importBackup } from '../lib/backup';
import { pickAvatar } from '../components/AvatarCrop';
import { StatusPicker } from '../components/StatusPicker';
import { WebSocketTransport, PROTOCOL_VERSION } from '../transport';

export function SubPage({ title, en, children, right }: { title: string; en?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="page">
      <div className="page-header">
        <Tap className="circle-btn" scale={0.88} onClick={() => useUI.getState().pop()} aria-label="返回">
          <IBack />
        </Tap>
        <h2>
          {en && <span className="serif" style={{ fontSize: 22, marginRight: 8 }}>{en}</span>}
          <span style={{ fontSize: en ? 13 : 17, color: en ? 'var(--muted)' : undefined }}>{title}</span>
        </h2>
        {right ?? <span style={{ width: 42 }} />}
      </div>
      <motion.div className="page-body" variants={listStagger} initial="hidden" animate="show">
        {children}
      </motion.div>
    </div>
  );
}

export const Card = ({ children, style }: { children: ReactNode; style?: React.CSSProperties }) => (
  <motion.div variants={listItem} className="card" style={{ overflow: 'hidden', ...style }}>
    {children}
  </motion.div>
);
export const Title = ({ en, children }: { en?: string; children: ReactNode }) => (
  <motion.div variants={listItem} className="section-title">
    {en && <span className="en">{en}</span>}
    {children}
  </motion.div>
);
export const Row = ({ label, sub, children, onClick }: { label: ReactNode; sub?: ReactNode; children?: ReactNode; onClick?: () => void }) => {
  const C: any = onClick ? motion.button : 'div';
  return (
    <C className="row" onClick={onClick} {...(onClick ? { whileTap: { backgroundColor: 'rgba(127,127,127,0.06)' } } : {})}>
      <div className="label">
        {label}
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children}
    </C>
  );
};

/* ---------------- 模型 ---------------- */
export function SettingsModel() {
  const s = useSettings();
  const preset = getPreset(s.activePreset);
  const slot = s.slot();
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  useEffect(() => {
    setModels([]);
    setResult(null);
  }, [s.activePreset]);

  const allModels = useMemo(() => Array.from(new Set([...preset.models, ...models])), [preset, models]);

  return (
    <SubPage title="模型与 API" en="Develop">
      <Title en="Provider">服务商</Title>
      <Card>
        <div className="field">
          <div className="chips">
            {PRESETS.map((p) => (
              <Tap key={p.id} scale={0.94} className={`chip ${s.activePreset === p.id ? 'on' : ''}`} onClick={() => s.set({ activePreset: p.id })}>
                {p.name}
              </Tap>
            ))}
          </div>
          {preset.note && <div className="hint">{preset.note}</div>}
        </div>
      </Card>
      <Title en="Connection">连接</Title>
      <Card>
        <div className="field">
          <label>Base URL</label>
          <input className="input" value={slot.baseUrl} onChange={(e) => s.setProvider(preset.id, { baseUrl: e.target.value })} placeholder="https://api.example.com/v1" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </div>
        <div className="field">
          <label>API Key {preset.needsKey ? '' : '（可选）'}</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" type={showKey ? 'text' : 'password'} value={slot.apiKey} onChange={(e) => s.setProvider(preset.id, { apiKey: e.target.value.trim() })} placeholder="sk-..." autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            <Tap className="btn sm" onClick={() => setShowKey((v) => !v)}>
              {showKey ? '隐藏' : '显示'}
            </Tap>
          </div>
          {preset.keyUrl && <div className="hint">在这里申请：{preset.keyUrl}</div>}
          <div className="hint">Key 只保存在本机，不会上传到任何服务器。</div>
        </div>
        <div className="field">
          <label>模型</label>
          <input className="input" list="model-list" value={slot.model} onChange={(e) => s.setProvider(preset.id, { model: e.target.value })} placeholder="模型名" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <datalist id="model-list">
            {allModels.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <div className="chips" style={{ marginTop: 4 }}>
            {allModels.slice(0, 24).map((m) => (
              <Tap key={m} scale={0.94} className={`chip ${slot.model === m ? 'on' : ''}`} onClick={() => s.setProvider(preset.id, { model: m })} style={{ fontSize: 12 }}>
                {m}
              </Tap>
            ))}
          </div>
        </div>
        <div className="btn-row">
          <Tap
            className="btn primary"
            disabled={testing}
            onClick={async () => {
              setTesting(true);
              setResult(null);
              const r = await testConnection(s.providerConfig());
              setResult({ ok: r.ok, text: r.ok ? `${r.message}${r.reply ? `：“${r.reply.slice(0, 30)}”` : ''}` : r.message });
              setTesting(false);
            }}
          >
            {testing ? '测试中…' : '测试连接'}
          </Tap>
          <Tap
            className="btn"
            disabled={loadingModels}
            onClick={async () => {
              setLoadingModels(true);
              try {
                const list = await createProvider(s.providerConfig()).listModels();
                setModels(list);
                toast(list.length ? `获取到 ${list.length} 个模型` : '没有获取到模型', list.length ? 'success' : 'info');
              } catch (e) {
                toast(toChineseError(e).message, 'error');
              }
              setLoadingModels(false);
            }}
          >
            {loadingModels ? '获取中…' : '获取模型列表'}
          </Tap>
        </div>
        {result && (
          <motion.div className={`test-result ${result.ok ? 'ok' : 'bad'}`} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
            {result.ok ? '✓ ' : '✕ '}
            {result.text}
          </motion.div>
        )}
      </Card>
      <Title en="Generation">生成参数</Title>
      <Card>
        <div className="field">
          <label>温度 {s.temperature.toFixed(2)}（越高越活泼）</label>
          <Slider value={s.temperature} min={0} max={1.6} step={0.05} onChange={(v) => s.set({ temperature: v })} />
        </div>
        <div className="field">
          <label>最大输出长度 {s.maxTokens} tokens</label>
          <Slider value={s.maxTokens} min={200} max={4000} step={100} onChange={(v) => s.set({ maxTokens: v })} />
          <div className="hint">推理模型（如 deepseek-reasoner）思考也占长度，建议 ≥ 1500。</div>
        </div>
        <div className="field">
          <label>上下文条数 {s.contextSize}</label>
          <Slider value={s.contextSize} min={6} max={120} step={2} onChange={(v) => s.set({ contextSize: v })} />
        </div>
      </Card>
    </SubPage>
  );
}

/* ---------------- 聊天行为 ---------------- */
export function SettingsChat({ focus }: { focus?: string }) {
  const s = useSettings();
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const reload = () => void db.stickers.orderBy('name').toArray().then(setStickers);
  useEffect(() => {
    reload();
    if (focus === 'stickers') setTimeout(() => document.getElementById('stickers')?.scrollIntoView({ behavior: 'smooth' }), 400);
  }, []);
  return (
    <SubPage title="聊天与感知" en="Sense">
      <Title en="Rhythm">回复节奏</Title>
      <Card>
        <Row label="回复方式" sub="拟人：逐条出现、有打字时间；流式：边生成边显示">
          <div className="seg">
            {(['human', 'stream'] as const).map((m) => (
              <button key={m} className={s.replyMode === m ? 'on' : ''} onClick={() => s.set({ replyMode: m })}>
                {s.replyMode === m && <motion.i layoutId="seg-mode" className="seg-pill" />}
                <span>{m === 'human' ? '拟人' : '流式'}</span>
              </button>
            ))}
          </div>
        </Row>
        <div className="field">
          <label>打字速度 ×{s.typingSpeed.toFixed(1)}</label>
          <Slider value={s.typingSpeed} min={0.5} max={3} step={0.1} onChange={(v) => s.set({ typingSpeed: v })} />
        </div>
        <div className="field">
          <label>等你说完再回复 {(s.debounceMs / 1000).toFixed(1)} 秒</label>
          <Slider value={s.debounceMs} min={300} max={5000} step={100} onChange={(v) => s.set({ debounceMs: v })} />
          <div className="hint">连续发几条消息时，TA 会等你说完再一起回复。</div>
        </div>
        <Row label="被打断时" sub="TA 正在回复时你又发了消息">
          <div className="seg">
            {(['interrupt', 'wait'] as const).map((m) => (
              <button key={m} className={s.interruptMode === m ? 'on' : ''} onClick={() => s.set({ interruptMode: m })}>
                {s.interruptMode === m && <motion.i layoutId="seg-int" className="seg-pill" />}
                <span>{m === 'interrupt' ? '改口重答' : '说完再答'}</span>
              </button>
            ))}
          </div>
        </Row>
        <div className="field">
          <label>单条气泡最长 {s.maxBubbleLen ? `${s.maxBubbleLen} 字` : '不限'}</label>
          <Slider value={s.maxBubbleLen} min={0} max={160} step={10} onChange={(v) => s.set({ maxBubbleLen: v })} />
        </div>
        <Row label="连发追问" sub="回复后偶尔忍不住再补一句">
          <Switch on={s.doubleText} onChange={(v) => s.set({ doubleText: v })} />
        </Row>
        <div className="field">
          <label>主动找你聊天：{s.proactiveMinutes ? `闲置 ${s.proactiveMinutes} 分钟后` : '关闭'}</label>
          <Slider value={s.proactiveMinutes} min={0} max={60} step={1} onChange={(v) => s.set({ proactiveMinutes: v })} />
          <div className="hint">仅在 App 打开时生效。</div>
        </div>
      </Card>
      <Title en="Mind">思考与记忆</Title>
      <Card>
        <Row label="显示思考块" sub="✦ Thinking 2.8s，点开看 TA 的内心">
          <Switch on={s.showThoughts} onChange={(v) => s.set({ showThoughts: v })} />
        </Row>
        <Row label="思考标记" sub="胶囊：✦ Thinking 2.8s；简约：↯ 思考 3 轮 2✿">
          <div className="seg">
            {(
              [
                ['pill', '胶囊'],
                ['meta', '简约'],
              ] as ['pill' | 'meta', string][]
            ).map(([k, l]) => (
              <button key={k} className={s.thoughtStyle === k ? 'on' : ''} onClick={() => s.set({ thoughtStyle: k })}>
                {s.thoughtStyle === k && <motion.i layoutId="seg-ts" className="seg-pill" />}
                <span>{l}</span>
              </button>
            ))}
          </div>
        </Row>
        <Row label="内心独白" sub="让普通模型也写下真实的小心思（<think>）">
          <Switch on={s.innerThoughts} onChange={(v) => s.set({ innerThoughts: v })} />
        </Row>
        <Row label="自动记忆" sub="每聊一阵自动提取关于你的事实与摘要">
          <Switch on={s.autoMemory} onChange={(v) => s.set({ autoMemory: v })} />
        </Row>
        <Row label="识图" sub="把你发的图片交给模型（需模型支持视觉）">
          <Switch on={s.vision} onChange={(v) => s.set({ vision: v })} />
        </Row>
        <Row label="感知" sub="让 TA 知道手机电量等状态">
          <Switch on={s.sense} onChange={(v) => s.set({ sense: v })} />
        </Row>
      </Card>
      <Title en="Details">细节</Title>
      <Card>
        <Row label="已读回执">
          <Switch on={s.readReceipts} onChange={(v) => s.set({ readReceipts: v })} />
        </Row>
        <Row label="每条消息都显示头像">
          <Switch on={s.avatarEveryBubble} onChange={(v) => s.set({ avatarEveryBubble: v })} />
        </Row>
        <Row label="震动反馈">
          <Switch on={s.haptics} onChange={(v) => s.set({ haptics: v })} />
        </Row>
        <Row label="后台通知" sub="App 在后台时，TA 的消息以通知提醒">
          <Switch on={s.notifyInBackground} onChange={(v) => s.set({ notifyInBackground: v })} />
        </Row>
        <div className="field">
          <label>拍一拍文案</label>
          <input className="input" value={s.nudgeText} onChange={(e) => s.set({ nudgeText: e.target.value })} placeholder="拍了拍 / 亲了亲 / 揉了揉" />
          <div className="hint">预览：你{s.nudgeText || '拍了拍'} 星瞳（双击头像也能拍一拍）</div>
        </div>
        <div className="field">
          <label>群聊每轮最多几人发言：{s.groupMaxResponders}</label>
          <Slider value={s.groupMaxResponders} min={1} max={5} step={1} onChange={(v) => s.set({ groupMaxResponders: v })} />
        </div>
      </Card>
      <div id="stickers" />
      <Title en="Stickers">表情包</Title>
      <Card>
        <div className="field">
          <div className="hint">导入图片作为表情包，文件名就是表情名（如“蹭蹭.png”）。角色会在合适的时候发给你。</div>
          <div className="sticker-grid">
            {stickers.map((st) => (
              <Tap
                key={st.id}
                scale={0.92}
                onClick={async () => {
                  const name = await useUI.getState().prompt('表情名', { value: st.name, message: '清空名字可删除这个表情' });
                  if (name === null) return;
                  if (!name.trim()) await db.stickers.delete(st.id);
                  else await db.stickers.update(st.id, { name: name.trim() });
                  reload();
                }}
              >
                <img src={st.image} alt={st.name} />
                <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, fontSize: 10, background: 'rgba(0,0,0,.35)', color: '#fff' }}>{st.name}</span>
              </Tap>
            ))}
          </div>
          <Tap
            className="btn"
            onClick={async () => {
              const files = await pickFiles('image/*', true);
              for (const f of files) {
                const image = await resizeImage(f, 256, 0.9);
                await db.stickers.put({ id: uid('stk_'), name: f.name.replace(/\.[^.]+$/, '').slice(0, 20), image, createdAt: Date.now() });
              }
              if (files.length) toast(`导入了 ${files.length} 个表情`, 'success');
              reload();
            }}
          >
            导入表情图片
          </Tap>
        </div>
      </Card>
    </SubPage>
  );
}

/* ---------------- 外观 ---------------- */
export function SettingsAppearance() {
  const s = useSettings();
  return (
    <SubPage title="主题与背景" en="Themes">
      <Card>
        <Tap className="gs-entry" scale={0.98} onClick={() => useUI.getState().push('glass-studio')}>
          <span className="gs-ico" style={{ backgroundImage: 'url(bg/aurora.webp)' }} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <b>玻璃工坊</b>
            <small>调模糊 / 饱和 / 透光 / 边光 / 边线 / 折射 / 圆角，切换全局背景</small>
          </span>
          <span className="muted" style={{ fontSize: 20 }}>›</span>
        </Tap>
      </Card>
      <Title en="Themes">主题</Title>
      <Card>
        <div className="theme-grid">
          <motion.button className="theme-swatch gs-swatch" style={{ background: 'url(bg/aurora.webp) center / cover', color: '#fff' }} whileTap={{ scale: 0.94 }} onClick={() => useUI.getState().push('glass-studio')}>
            <div className="mini-b" style={{ background: 'rgba(255,255,255,.35)' }} />
            <div className="mini-b r" style={{ background: 'rgba(255,255,255,.22)' }} />
            <div className="en">Glass</div>
            <div className="nm">玻璃工坊 ✦</div>
          </motion.button>
          {THEMES.map((t) => (
            <motion.button
              key={t.id}
              className={`theme-swatch ${s.theme === t.id ? 'on' : ''}`}
              style={{ background: t.photo ? `${t.veil ?? ''}${t.veil ? ', ' : ''}url(${t.photo}) center / cover, ${t.preview.bg}` : t.preview.bg, color: t.dark ? '#eee' : '#444' }}
              whileTap={{ scale: 0.94 }}
              onClick={(e) => switchTheme(t.id, () => flushSync(() => s.set({ theme: t.id })), { x: e.clientX, y: e.clientY })}
            >
              {s.theme === t.id && (
                <motion.span className="check" layoutId="theme-check" transition={{ type: 'spring', stiffness: 500, damping: 30 }}>
                  <ICheck />
                </motion.span>
              )}
              <div className="mini-b" style={{ background: t.preview.ai }} />
              <div className="mini-b r" style={{ background: t.preview.me }} />
              <div className="mini-b" style={{ background: t.preview.ai, width: '50%' }} />
              <div className="en">{t.en}</div>
              <div className="nm">{t.name}</div>
            </motion.button>
          ))}
        </div>
      </Card>
      <Title en="Bubbles">气泡</Title>
      <Card>
        <Row label="气泡样式">
          <div className="seg">
            {(
              [
                ['solid', '实心'],
                ['glass', '玻璃'],
                ['outline', '描边'],
                ['notail', '无尾'],
              ] as [BubbleStyle, string][]
            ).map(([k, l]) => (
              <button key={k} className={s.bubbleStyle === k ? 'on' : ''} onClick={() => s.set({ bubbleStyle: k })}>
                {s.bubbleStyle === k && <motion.i layoutId="seg-bs" className="seg-pill" />}
                <span>{l}</span>
              </button>
            ))}
          </div>
        </Row>
        <Row label="玻璃质感" sub="自动：按设备性能选择；轻量：气泡不做实时模糊，长聊天更省电">
          <div className="seg">
            {(
              [
                ['auto', '自动'],
                ['full', '全玻璃'],
                ['lite', '轻量'],
                ['off', '关闭'],
              ] as [GlassMode, string][]
            ).map(([k, l]) => (
              <button key={k} className={s.glass === k ? 'on' : ''} onClick={() => s.set({ glass: k })}>
                {s.glass === k && <motion.i layoutId="seg-gl" className="seg-pill" />}
                <span>{l}</span>
              </button>
            ))}
          </div>
        </Row>
        <div className="field">
          <label>圆角 {s.bubbleRadius}px</label>
          <Slider value={s.bubbleRadius} min={4} max={30} onChange={(v) => s.set({ bubbleRadius: v })} />
        </div>
        <div className="field">
          <label>字号 {s.fontSize}px</label>
          <Slider value={s.fontSize} min={13} max={19} onChange={(v) => s.set({ fontSize: v })} />
        </div>
      </Card>
      <Title en="Wallpaper">全局背景</Title>
      <Card>
        <div className="btn-row">
          <Tap
            className="btn primary"
            onClick={async () => {
              const [f] = await pickFiles('image/*');
              if (!f) return;
              try {
                s.set({ bgImage: await resizeImage(f, 1600, 0.85), bgId: 'custom' });
              } catch (e) {
                toast((e as Error).message, 'error');
              }
            }}
          >
            从相册选择
          </Tap>
          <Tap className="btn" onClick={() => useUI.getState().push('glass-studio')}>
            背景库
          </Tap>
          {s.bgId && (
            <Tap className="btn" onClick={() => s.set({ bgId: '' })}>
              恢复主题背景
            </Tap>
          )}
        </div>
        {s.bgId && (
          <>
            <div className="field">
              <label>模糊 {s.bgBlur}px</label>
              <Slider value={s.bgBlur} min={0} max={30} onChange={(v) => s.set({ bgBlur: v })} />
            </div>
            <div className="field">
              <label>暗化 {Math.round(s.bgDim * 100)}%</label>
              <Slider value={s.bgDim} min={0} max={0.8} step={0.02} onChange={(v) => s.set({ bgDim: v })} />
            </div>
          </>
        )}
      </Card>
    </SubPage>
  );
}

/* ---------------- 我 ---------------- */
export function ProfilePage() {
  const s = useSettings();
  const date = s.anniversary ? new Date(s.anniversary) : null;
  const val = date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` : '';
  return (
    <SubPage title="我的资料" en="Myself">
      <Card>
        <div className="field" style={{ alignItems: 'center' }}>
          <Avatar src={s.userAvatar} size={84} ring />
        </div>
        <div className="avatar-grid" style={{ justifyContent: 'center' }}>
          {Object.keys(AVATAR_PRESETS).map((k) => (
            <motion.button key={k} whileTap={{ scale: 0.9 }} className={s.userAvatar === `preset:${k}` ? 'on' : ''} onClick={() => s.set({ userAvatar: `preset:${k}` })}>
              <Avatar src={`preset:${k}`} size={44} />
            </motion.button>
          ))}
          <motion.button whileTap={{ scale: 0.9 }} onClick={async () => { const a = await pickAvatar('gallery'); if (a) s.set({ userAvatar: a }); }} className="av-add" aria-label="从相册选择头像">
            ＋
          </motion.button>
          <motion.button whileTap={{ scale: 0.9 }} onClick={async () => { const a = await pickAvatar('camera'); if (a) s.set({ userAvatar: a }); }} className="av-add" aria-label="拍照作为头像">
            📷
          </motion.button>
        </div>
        <div className="field">
          <label>你的名字（TA 会这样称呼你）</label>
          <input className="input" value={s.userName} onChange={(e) => s.set({ userName: e.target.value })} />
        </div>
        <div className="field">
          <label>个性签名</label>
          <input className="input" value={s.moodLine} maxLength={40} onChange={(e) => s.set({ moodLine: e.target.value })} placeholder="Grey mood" />
        </div>
        <div className="field">
          <label>我的状态</label>
          <StatusPicker value={s.userStatus} onChange={(v) => s.set({ userStatus: v })} />
        </div>
        <div className="field">
          <label>纪念日（在一起的第一天）</label>
          <input className="input" type="date" value={val} onChange={(e) => s.set({ anniversary: e.target.value ? new Date(e.target.value + 'T00:00:00').getTime() : 0 })} />
        </div>
      </Card>
    </SubPage>
  );
}

/* ---------------- 备份 ---------------- */
export function BackupPage() {
  const [busy, setBusy] = useState(false);
  return (
    <SubPage title="备份与恢复" en="Works">
      <Card>
        <Row label="导出备份" sub="角色、聊天、记忆、日记、提醒、设置、表情包、网络歌曲（本地音频文件不导出）">
          <Tap
            className="btn sm primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const where = await exportBackup();
                toast(`已导出：${where}`, 'success');
              } catch (e) {
                toast('导出失败：' + (e as Error).message, 'error');
              }
              setBusy(false);
            }}
          >
            导出
          </Tap>
        </Row>
        <Row label="从备份恢复" sub="会覆盖当前全部数据">
          <Tap
            className="btn sm"
            disabled={busy}
            onClick={async () => {
              const [f] = await pickFiles('application/json,.json');
              if (!f) return;
              if (!(await useUI.getState().confirm('确定恢复？', '当前数据将被备份内容覆盖。', true))) return;
              setBusy(true);
              try {
                await importBackup(await f.text());
                toast('恢复成功，正在重新载入…', 'success');
                setTimeout(() => location.reload(), 900);
              } catch (e) {
                toast('恢复失败：' + (e as Error).message, 'error');
              }
              setBusy(false);
            }}
          >
            导入
          </Tap>
        </Row>
        <Row label="关于 Muse Chat" onClick={() => useUI.getState().push('about')}>
          <span className="val">v1.0.0</span>
        </Row>
      </Card>
    </SubPage>
  );
}

export function AboutPage() {
  return (
    <SubPage title="关于" en="About">
      <Card>
        <div className="field" style={{ alignItems: 'center', textAlign: 'center' }}>
          <span className="script" style={{ fontSize: 48 }}>Muse</span>
          <div className="muted" style={{ letterSpacing: 3 }}>星瞳 · v1.0.0</div>
          <p style={{ lineHeight: 1.8, fontSize: 13.5 }}>
            一个像真人一样聊天的 AI 伴侣。所有数据都只保存在你的手机里，API Key 直接从手机发往你选择的模型服务商。
          </p>
          <p className="small muted" style={{ lineHeight: 1.8 }}>
            开源：github.com/YunChi001/muse-chat（MIT）
            <br />
            字体：Cormorant Garamond、Great Vibes、Caveat、Quicksand（SIL OFL 1.1）
            <br />
            第三方许可证详见仓库 NOTICE 文件。
          </p>
        </div>
      </Card>
    </SubPage>
  );
}

/* ---------------- 联机（实验） ---------------- */
export function NetworkPage() {
  const s = useSettings();
  const [url, setUrl] = useState('wss://');
  const [status, setStatus] = useState('未连接');
  const [t, setT] = useState<WebSocketTransport | null>(null);
  useEffect(() => () => void t?.disconnect(), [t]);
  return (
    <SubPage title="联机与插件" en="Plugins">
      <Card>
        <div className="field">
          <div className="hint" style={{ fontSize: 13, lineHeight: 1.8 }}>
            Muse 的消息层是可替换的 Transport：现在所有角色都在本机运行；联机版会把同样格式的消息（协议 v{PROTOCOL_VERSION}，见仓库 docs/PROTOCOL.md）发到 WebSocket / Supabase Realtime 服务器，让真人好友和别人的 AI 角色加入你的群聊。
          </div>
        </div>
        <div className="field">
          <label>服务器地址（实验）</label>
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} autoCapitalize="off" spellCheck={false} />
        </div>
        <div className="btn-row">
          <Tap
            className="btn primary"
            onClick={async () => {
              await t?.disconnect();
              const tr = new WebSocketTransport(url, { id: `user:${s.userName}`, kind: 'human', name: s.userName });
              tr.onStatus((st) => setStatus({ offline: '未连接', connecting: '连接中…', online: '已连接', error: '连接失败' }[st]));
              setT(tr);
              try {
                await tr.connect();
                toast('已连接到联机服务器', 'success');
              } catch {
                toast('连接失败：请检查地址，或服务器尚未部署', 'error');
              }
            }}
          >
            测试连接
          </Tap>
          <span className="muted small" style={{ alignSelf: 'center' }}>
            状态：{status}
          </span>
        </div>
      </Card>
    </SubPage>
  );
}
