import { motion } from 'framer-motion';
import { useMemo, useRef, useState } from 'react';
import { useChat } from '../store/chat';
import { useUI } from '../store/ui';
import { Avatar, Empty, Sheet, Tap, listItem, listStagger } from '../components/ui';
import { IPlus } from '../components/Icons';
import { formatListTime } from '../lib/util';
import type { Conversation } from '../types';

type Folder = 'all' | 'unread' | 'single' | 'group' | 'agent';
const FOLDERS: [Folder, string][] = [
  ['all', '全部'],
  ['unread', '未读'],
  ['single', '单聊'],
  ['group', '群聊'],
  ['agent', 'Agent'],
];

export function ChatList({ selectedId, onOpen }: { selectedId?: string; onOpen: (id: string) => void }) {
  const conversations = useChat((s) => s.conversations);
  const characters = useChat((s) => s.characters);
  // 只订阅“谁在输入”的摘要：流式生成时不再每 60ms 重渲染整张列表
  const typingKey = useChat((s) =>
    Object.entries(s.live)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}:${v!.thinkingText && !v!.thinkingDone ? 't' : 'w'}`)
      .join('|'),
  );
  const typing = useMemo(() => new Map(typingKey ? typingKey.split('|').map((x) => x.split(':') as [string, string]) : []), [typingKey]);
  const [folder, setFolder] = useState<Folder>('all');
  const [menu, setMenu] = useState<Conversation | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longed = useRef(false);

  const list = conversations.filter((c) => {
    if (folder === 'unread') return c.unread > 0;
    if (folder === 'single') return c.kind === 'single';
    if (folder === 'group') return c.kind === 'group';
    if (folder === 'agent') return c.memberIds.some((id) => characters[id]?.agent);
    return true;
  });

  const open = (c: Conversation, e: React.MouseEvent) => {
    if (longed.current) return;
    // 共享元素：记下列表头像位置，聊天页标题栏头像从这里“飞”过去
    const av = (e.currentTarget as HTMLElement).querySelector('.avatar');
    if (av && c.kind === 'single' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const r = av.getBoundingClientRect();
      const tx = 14 + 30 + 8 + 46 + 10 + 28; // 标题栏头像中心的大致 x（返回键 + 圆按钮之后）
      const ty = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top')) || 0) + 12 + 28;
      useUI.setState({ openFrom: { x: r.left + r.width / 2 - tx - window.innerWidth * 0, y: r.top + r.height / 2 - ty, s: r.width / 56 } });
    }
    onOpen(c.id);
  };

  return (
    <div className="page with-tabbar">
      <div className="page-header">
        <h1>
          Messages<small>消息</small>
        </h1>
        <Tap className="circle-btn" scale={0.88} onClick={() => useUI.getState().push('group-new')} aria-label="新建群聊">
          <IPlus />
        </Tap>
      </div>
      <div className="folder-bar">
        {FOLDERS.map(([k, l]) => (
          <button key={k} className={folder === k ? 'on' : ''} onClick={() => setFolder(k)}>
            {folder === k && <motion.i layoutId="folder-pill" className="folder-pill" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
            <span>{l}</span>
          </button>
        ))}
      </div>
      <div className="page-body">
        {list.length === 0 ? (
          <Empty>{conversations.length === 0 ? '还没有会话，去「联系人」找个角色聊天吧' : '这个分组里还没有会话'}</Empty>
        ) : (
          <motion.div className="list" variants={listStagger} initial="hidden" animate="show">
            {list.map((c) => {
              const members = c.memberIds.map((id) => characters[id]).filter(Boolean);
              const t = typing.get(c.id);
              return (
                <motion.button
                  layout="position"
                  key={c.id}
                  variants={listItem}
                  className={`list-item ${selectedId === c.id ? 'selected' : ''}`}
                  whileTap={{ scale: 0.98 }}
                  onPointerDown={() => {
                    longed.current = false;
                    press.current = setTimeout(() => {
                      longed.current = true;
                      setMenu(c);
                    }, 480);
                  }}
                  onPointerUp={() => press.current && clearTimeout(press.current)}
                  onPointerLeave={() => press.current && clearTimeout(press.current)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu(c);
                  }}
                  onClick={(e) => open(c, e)}
                >
                  {c.kind === 'group' ? (
                    <div className="avatar-stack">
                      {members.slice(0, 2).map((m, i) => (
                        <Avatar key={m.id} src={m.avatar} size={34} className={i ? 'b' : 'a'} />
                      ))}
                    </div>
                  ) : (
                    <span className="av-wrap">
                      <Avatar src={members[0]?.avatar} size={50} />
                      {members[0]?.status?.emoji && (!members[0].status.until || members[0].status.until > Date.now()) && <i className="av-status">{members[0].status.emoji}</i>}
                    </span>
                  )}
                  <div className="meta">
                    <div className="row1">
                      <span className="name">{c.kind === 'group' ? c.title : members[0]?.name ?? c.title}</span>
                      {c.pinned && <span className="tag">置顶</span>}
                      {c.kind === 'group' && <span className="tag">群</span>}
                      {members[0]?.agent && c.kind === 'single' && <span className="tag">Agent</span>}
                      <span className="time">{formatListTime(c.updatedAt)}</span>
                    </div>
                    <div className="row1">
                      <span className="preview" style={{ flex: 1 }}>
                        {t ? <span style={{ color: 'var(--accent)' }}>{t === 't' ? '正在思考…' : '正在输入…'}</span> : c.draft ? <><span className="draft">[草稿]</span> {c.draft}</> : c.lastPreview || '　'}
                      </span>
                      {c.muted && <span className="muted-ic">🔕</span>}
                      {c.unread > 0 && <span className={`badge ${c.muted ? 'quiet' : ''}`}>{c.muted ? '' : c.unread > 99 ? '99+' : c.unread}</span>}
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </motion.div>
        )}
      </div>
      <Sheet open={!!menu} onClose={() => setMenu(null)}>
        {menu && (
          <div className="menu-list">
            <button onClick={() => { void useChat.getState().updateConversation(menu.id, { pinned: !menu.pinned }); setMenu(null); }}>
              <span className="ico">⇡</span>
              {menu.pinned ? '取消置顶' : '置顶聊天'}
            </button>
            <button onClick={() => { void useChat.getState().updateConversation(menu.id, { muted: !menu.muted }); setMenu(null); }}>
              <span className="ico">🔕</span>
              {menu.muted ? '关闭免打扰' : '消息免打扰'}
            </button>
            <button onClick={() => { void useChat.getState().updateConversation(menu.id, { unread: menu.unread ? 0 : 1 }); setMenu(null); }}>
              <span className="ico">●</span>
              {menu.unread ? '标为已读' : '标为未读'}
            </button>
            <button
              className="danger"
              onClick={async () => {
                const c = menu;
                setMenu(null);
                if (await useUI.getState().confirm('删除这个会话？', '聊天记录会被删除，角色和记忆保留。', true)) await useChat.getState().deleteConversation(c.id);
              }}
            >
              <span className="ico">✕</span>删除会话
            </button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
