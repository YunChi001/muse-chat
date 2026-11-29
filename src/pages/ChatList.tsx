import { motion } from 'framer-motion';
import { useChat } from '../store/chat';
import { useUI } from '../store/ui';
import { Avatar, Empty, Tap, listItem, listStagger } from '../components/ui';
import { IPlus } from '../components/Icons';
import { formatListTime } from '../lib/util';

export function ChatList({ selectedId, onOpen }: { selectedId?: string; onOpen: (id: string) => void }) {
  const conversations = useChat((s) => s.conversations);
  const characters = useChat((s) => s.characters);
  const live = useChat((s) => s.live);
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
      <div className="page-body">
        {conversations.length === 0 ? (
          <Empty>还没有会话，去「联系人」找个角色聊天吧</Empty>
        ) : (
          <motion.div className="list" variants={listStagger} initial="hidden" animate="show">
            {conversations.map((c) => {
              const members = c.memberIds.map((id) => characters[id]).filter(Boolean);
              const typing = live[c.id];
              return (
                <motion.button
                  layout
                  key={c.id}
                  variants={listItem}
                  className={`list-item ${selectedId === c.id ? 'selected' : ''}`}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => onOpen(c.id)}
                >
                  {c.kind === 'group' ? (
                    <div className="avatar-stack">
                      {members.slice(0, 2).map((m, i) => (
                        <Avatar key={m.id} src={m.avatar} size={34} className={i ? 'b' : 'a'} />
                      ))}
                    </div>
                  ) : (
                    <Avatar src={members[0]?.avatar} size={50} />
                  )}
                  <div className="meta">
                    <div className="row1">
                      <span className="name">{c.kind === 'group' ? c.title : members[0]?.name ?? c.title}</span>
                      {c.pinned && <span className="tag">置顶</span>}
                      {c.kind === 'group' && <span className="tag">群</span>}
                      <span className="time">{formatListTime(c.updatedAt)}</span>
                    </div>
                    <div className="row1">
                      <span className="preview" style={{ flex: 1 }}>
                        {typing ? <span style={{ color: 'var(--accent)' }}>{typing.thinkingText && !typing.thinkingDone ? '正在思考…' : '正在输入…'}</span> : c.lastPreview || '　'}
                      </span>
                      {c.unread > 0 && <span className="badge">{c.unread > 99 ? '99+' : c.unread}</span>}
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </motion.div>
        )}
      </div>
    </div>
  );
}
