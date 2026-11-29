import { motion } from 'framer-motion';
import { useMemo, useState } from 'react';
import { useChat } from '../store/chat';
import { useUI, toast } from '../store/ui';
import { Avatar, Tap } from '../components/ui';
import { ICheck } from '../components/Icons';
import { SubPage, Card } from './Settings';

export function GroupNew() {
  const charMap = useChat((s) => s.characters);
  const characters = useMemo(() => Object.values(charMap), [charMap]);
  const [sel, setSel] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  return (
    <SubPage
      title="新建群聊"
      en="Group"
      right={
        <Tap
          className="btn sm primary"
          onClick={async () => {
            if (sel.length < 2) return toast('至少选两个角色', 'error');
            const names = sel.map((id) => useChat.getState().characters[id]?.name).join('、');
            const id = await useChat.getState().createGroup(title.trim() || `${names}`.slice(0, 16), sel);
            useUI.setState({ stack: [] });
            const wide = window.matchMedia('(min-width: 820px)').matches;
            if (wide) useUI.getState().open('chat', { convId: id });
            else useUI.getState().push('chat', { convId: id });
          }}
        >
          创建
        </Tap>
      }
    >
      <Card>
        <div className="field">
          <label>群名</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="比如：深夜电台" />
        </div>
      </Card>
      <div className="section-title">选择成员（{sel.length}）</div>
      <div className="list">
        {characters.map((c) => {
          const on = sel.includes(c.id);
          return (
            <motion.button key={c.id} className={`list-item ${on ? 'selected' : ''}`} whileTap={{ scale: 0.98 }} onClick={() => setSel((s) => (on ? s.filter((x) => x !== c.id) : [...s, c.id]))}>
              <Avatar src={c.avatar} size={44} />
              <div className="meta">
                <div className="name">{c.name}</div>
                <div className="preview">{c.relationship}</div>
              </div>
              <motion.span animate={{ scale: on ? 1 : 0.6, opacity: on ? 1 : 0.25 }} className="circle-btn" style={{ width: 28, height: 28, background: on ? 'var(--accent)' : undefined, color: on ? '#fff' : undefined }}>
                <ICheck style={{ width: 16, height: 16 }} />
              </motion.span>
            </motion.button>
          );
        })}
      </div>
      {characters.length < 2 && <div className="empty">角色不够两个，先去「联系人」创建新角色吧</div>}
    </SubPage>
  );
}
