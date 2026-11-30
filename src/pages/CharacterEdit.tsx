import { motion } from 'framer-motion';
import { useState } from 'react';
import { useChat } from '../store/chat';
import { useUI, toast } from '../store/ui';
import type { Character } from '../types';
import { Avatar, Tap } from '../components/ui';
import { AVATAR_PRESETS } from '../lib/avatars';
import { uid } from '../lib/util';
import { pickAvatar } from '../components/AvatarCrop';
import { StatusPicker } from '../components/StatusPicker';
import { DEFAULT_CHARACTER } from '../engine/prompt';
import { SubPage, Card, Title } from './Settings';

const TEMPLATE = {
  persona: '【名字】，【年龄】岁，【身份/职业】。喜欢【爱好】，讨厌【讨厌的东西】。性格【性格关键词】，有自己的小脾气和生活。对对方真心在意，会记住对方说过的事。',
  style: DEFAULT_CHARACTER.style,
  examples: '用户：在干嘛\n【名字】：刚洗完澡\n【名字】：头发还没吹 好冷',
};

export function CharacterEdit({ id }: { id?: string }) {
  const existing = useChat((s) => (id ? s.characters[id] : undefined));
  const [c, setC] = useState<Character>(
    () =>
      existing ?? {
        id: uid('ch_'),
        name: '',
        avatar: 'preset:sakura',
        persona: '',
        style: DEFAULT_CHARACTER.style,
        relationship: '',
        examples: '',
        greeting: '',
        createdAt: Date.now(),
        affection: 10,
      },
  );
  const set = (p: Partial<Character>) => setC((x) => ({ ...x, ...p }));
  const isNew = !existing;

  const save = async () => {
    if (!c.name.trim()) {
      toast('给 TA 起个名字吧', 'error');
      return false;
    }
    await useChat.getState().upsertCharacter({ ...c, name: c.name.trim() });
    toast('已保存', 'success');
    return true;
  };

  return (
    <SubPage
      title={isNew ? '新角色' : '角色设定'}
      en="Persona"
      right={
        <Tap className="btn sm primary" onClick={async () => (await save()) && useUI.getState().pop()}>
          保存
        </Tap>
      }
    >
      <Card>
        <div className="field" style={{ alignItems: 'center' }}>
          <motion.div key={c.avatar} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 22 }}>
            <Avatar src={c.avatar} size={92} ring />
          </motion.div>
        </div>
        <div className="avatar-grid" style={{ justifyContent: 'center', paddingTop: 0 }}>
          {Object.keys(AVATAR_PRESETS).map((k) => (
            <motion.button key={k} whileTap={{ scale: 0.9 }} className={c.avatar === `preset:${k}` ? 'on' : ''} onClick={() => set({ avatar: `preset:${k}` })}>
              <Avatar src={`preset:${k}`} size={42} />
            </motion.button>
          ))}
          <motion.button whileTap={{ scale: 0.9 }} className="av-add" aria-label="从相册选择头像（支持 GIF）" onClick={async () => { const a = await pickAvatar('gallery'); if (a) set({ avatar: a }); }}>
            ＋
          </motion.button>
          <motion.button whileTap={{ scale: 0.9 }} className="av-add" aria-label="拍照作为头像" onClick={async () => { const a = await pickAvatar('camera'); if (a) set({ avatar: a }); }}>
            📷
          </motion.button>
        </div>
        <div className="field">
          <label>名字</label>
          <input className="input" value={c.name} onChange={(e) => set({ name: e.target.value })} placeholder="比如：Dawn" />
        </div>
        <div className="field">
          <label>个性签名</label>
          <input className="input" value={c.signature ?? ''} maxLength={40} onChange={(e) => set({ signature: e.target.value })} placeholder="TA 的签名，显示在联系人列表" />
        </div>
        <div className="field">
          <label>状态（TA 聊天时也会自己改）</label>
          <StatusPicker value={c.status} onChange={(v) => set({ status: v })} />
        </div>
        <div className="field">
          <label>和你的关系</label>
          <input className="input" value={c.relationship} onChange={(e) => set({ relationship: e.target.value })} placeholder="恋人 / 青梅竹马 / 损友 / 室友…" />
        </div>
      </Card>
      <Title en="Soul">人设</Title>
      <Card>
        <div className="field">
          <label>人物设定</label>
          <textarea className="textarea" rows={6} value={c.persona} onChange={(e) => set({ persona: e.target.value })} placeholder="TA 是谁、经历、性格、喜好、生活细节…越具体越像真人" />
          <div className="btn-row" style={{ padding: 0 }}>
            <Tap className="btn sm" onClick={() => set({ persona: c.persona || TEMPLATE.persona, style: c.style || TEMPLATE.style, examples: c.examples || TEMPLATE.examples })}>
              使用拟人模板
            </Tap>
            <Tap className="btn sm" onClick={() => set({ persona: DEFAULT_CHARACTER.persona, style: DEFAULT_CHARACTER.style, examples: DEFAULT_CHARACTER.examples, relationship: c.relationship || DEFAULT_CHARACTER.relationship })}>
              参考星瞳
            </Tap>
          </div>
        </div>
        <div className="field">
          <label>说话风格</label>
          <textarea className="textarea" rows={4} value={c.style} onChange={(e) => set({ style: e.target.value })} />
        </div>
        <div className="field">
          <label>示例对话（学语气用）</label>
          <textarea className="textarea" rows={4} value={c.examples} onChange={(e) => set({ examples: e.target.value })} placeholder={'用户：你好\n' + (c.name || 'TA') + '：嗯？'} />
        </div>
        <div className="field">
          <label>开场白（每行一条气泡）</label>
          <textarea className="textarea" rows={3} value={c.greeting} onChange={(e) => set({ greeting: e.target.value })} placeholder={'你来啦\n今天怎么样'} />
        </div>
        <div className="field">
          <label>专属模型（留空用全局设置）</label>
          <input className="input" value={c.model ?? ''} onChange={(e) => set({ model: e.target.value })} placeholder="例如 deepseek-reasoner" autoCapitalize="off" spellCheck={false} />
        </div>
      </Card>
      <div className="btn-row" style={{ padding: '18px 0' }}>
        <Tap
          className="btn primary"
          style={{ flex: 1 }}
          onClick={async () => {
            if (!(await save())) return;
            const convId = await useChat.getState().openSingleChat(c.id);
            const ui = useUI.getState();
            useUI.setState({ stack: ui.stack.slice(0, -1) });
            ui.push('chat', { convId });
          }}
        >
          开始聊天
        </Tap>
        {!isNew && (
          <Tap className="btn" onClick={() => useUI.getState().push('memory', { characterId: c.id })}>
            记忆
          </Tap>
        )}
        {!isNew && !c.builtin && (
          <Tap
            className="btn danger"
            onClick={async () => {
              if (await useUI.getState().confirm(`删除 ${c.name}？`, '与 TA 的聊天、记忆、日记都会被删除。', true)) {
                await useChat.getState().deleteCharacter(c.id);
                useUI.getState().pop();
              }
            }}
          >
            删除
          </Tap>
        )}
      </div>
    </SubPage>
  );
}
