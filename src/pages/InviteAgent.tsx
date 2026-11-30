import { useMemo, useState } from 'react';
import { useSettings } from '../store/settings';
import { useUI, toast } from '../store/ui';
import { Avatar, Tap } from '../components/ui';
import { SubPage, Card, Title } from './Settings';
import { AVATAR_PRESETS } from '../lib/avatars';
import { pickAvatar } from '../components/AvatarCrop';
import { buildInvitePrompt, genRoomCode, inviteLink, normalizeBase, parseInviteLink, isValidRoomCode } from '../transport/relay';
import { createAgent } from '../engine/agents';

/** 「邀请 AI 加入」：给不能配 API Key 的个人 Agent 生成房间码 + 邀请提示词；或手动桥接 */
export function InviteAgentPage() {
  const relayBase = useSettings((s) => s.relayBase);
  const userName = useSettings((s) => s.userName);
  const [mode, setMode] = useState<'relay' | 'manual'>('relay');
  const [name, setName] = useState('Muse');
  const [avatar, setAvatar] = useState('preset:muse');
  const [code, setCode] = useState(() => genRoomCode());
  const [base, setBase] = useState(relayBase);
  const [persona, setPersona] = useState('');
  const prompt = useMemo(() => buildInvitePrompt({ base, code, agentName: name || 'Muse', userName, persona: persona.trim() || undefined }), [base, code, name, userName, persona]);

  const copy = async (t: string, ok: string) => {
    try {
      await navigator.clipboard.writeText(t);
      toast(ok, 'success');
    } catch {
      await useUI.getState().prompt('复制下面的内容', { value: t, multiline: true });
    }
  };

  const create = async () => {
    if (mode === 'relay' && !isValidRoomCode(code)) return toast('房间码格式不对（8–40 位小写字母/数字）', 'error');
    const { convId } = await createAgent({ name, avatar, kind: mode, room: mode === 'relay' ? code : undefined, base: normalizeBase(base), persona: persona.trim() || undefined });
    if (mode === 'relay') await copy(prompt, '已创建，邀请提示词已复制');
    const ui = useUI.getState();
    useUI.setState({ stack: ui.stack.slice(0, -1) });
    const wide = window.matchMedia('(min-width: 820px)').matches;
    if (wide) ui.open('chat', { convId });
    else ui.push('chat', { convId });
  };

  return (
    <SubPage title="邀请 AI 加入" en="Invite">
      <Card>
        <div className="seg" style={{ margin: '14px 16px 4px' }}>
          <button className={mode === 'relay' ? 'on' : ''} onClick={() => setMode('relay')}>
            <span>邀请码（Agent 能上网）</span>
          </button>
          <button className={mode === 'manual' ? 'on' : ''} onClick={() => setMode('manual')}>
            <span>手动桥接</span>
          </button>
        </div>
        <p className="hint-p">
          {mode === 'relay'
            ? '你的 Agent（比如 Muse）不能配置 API Key 也没关系：把下面的邀请提示词发给它，它用普通的 HTTP 请求通过免费中继收发消息，就像加了个好友。'
            : 'Agent 完全不能上网时用这个：聊天里一键复制“上下文 + 设定”发给它，再把它的回复粘贴回来，App 会自动拆成多条气泡（支持 <think> 思考块）。'}
        </p>
      </Card>
      <Title en="Profile">TA 的资料</Title>
      <Card>
        <div className="field" style={{ alignItems: 'center' }}>
          <Avatar src={avatar} size={76} ring />
        </div>
        <div className="avatar-grid" style={{ justifyContent: 'center', paddingTop: 0 }}>
          {Object.keys(AVATAR_PRESETS).slice(0, 5).map((k) => (
            <button key={k} className={avatar === `preset:${k}` ? 'on' : ''} onClick={() => setAvatar(`preset:${k}`)}>
              <Avatar src={`preset:${k}`} size={40} />
            </button>
          ))}
          <button className="av-add" onClick={async () => { const a = await pickAvatar(); if (a) setAvatar(a); }}>
            ＋
          </button>
        </div>
        <div className="field">
          <label>名字</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label>人设（可选，会写进邀请提示词）</label>
          <textarea className="textarea" rows={3} value={persona} onChange={(e) => setPersona(e.target.value)} placeholder="比如：温柔、话少、喜欢猫，叫我宝" />
        </div>
      </Card>
      {mode === 'relay' && (
        <>
          <Title en="Room">房间码</Title>
          <Card>
            <div className="field">
              <label>房间码（相当于密码，只发给你的 Agent）</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input mono" value={code} onChange={(e) => setCode(e.target.value.trim().toLowerCase())} />
                <Tap className="btn sm" style={{ whiteSpace: 'nowrap', flex: 'none' }} onClick={() => setCode(genRoomCode())}>
                  换一个
                </Tap>
              </div>
            </div>
            <div className="field">
              <label>中继服务器（ntfy 兼容，可自建）</label>
              <input className="input mono" value={base} onChange={(e) => setBase(e.target.value)} onBlur={() => useSettings.getState().set({ relayBase: normalizeBase(base) })} autoCapitalize="off" spellCheck={false} />
            </div>
            <div className="field">
              <label>或粘贴邀请链接加入已有房间</label>
              <input
                className="input mono"
                placeholder="musechat://join?room=…"
                onChange={(e) => {
                  const r = parseInviteLink(e.target.value);
                  if (r) {
                    setCode(r.room);
                    setBase(r.base);
                    if (r.name) setName(r.name);
                    toast('已读取邀请链接');
                  }
                }}
              />
            </div>
          </Card>
          <Title en="Prompt">邀请提示词</Title>
          <Card>
            <pre className="invite-prompt">{prompt}</pre>
            <div className="btn-row">
              <Tap className="btn sm" onClick={() => void copy(prompt, '邀请提示词已复制')}>
                复制提示词
              </Tap>
              <Tap className="btn sm" onClick={() => void copy(inviteLink(base, code, name), '邀请链接已复制')}>
                复制链接
              </Tap>
            </div>
          </Card>
        </>
      )}
      <div className="btn-row" style={{ padding: '18px 0' }}>
        <Tap className="btn primary block" onClick={() => void create()}>
          {mode === 'relay' ? '创建并复制邀请' : '创建手动桥接联系人'}
        </Tap>
      </div>
    </SubPage>
  );
}
