import { motion } from 'framer-motion';
import { useMemo } from 'react';
import { useChat } from '../store/chat';
import { useUI } from '../store/ui';
import { Avatar, Tap, listItem, listStagger } from '../components/ui';
import { IPlus, IChevron, IUsers } from '../components/Icons';
import { statusLine } from '../lib/status';

export function Contacts({ onChat }: { onChat: (convId: string) => void }) {
  const charMap = useChat((s) => s.characters);
  const conversations = useChat((s) => s.conversations);
  const characters = useMemo(() => Object.values(charMap).sort((a, b) => a.createdAt - b.createdAt), [charMap]);
  const groups = useMemo(() => conversations.filter((c) => c.kind === 'group'), [conversations]);
  return (
    <div className="page with-tabbar">
      <div className="page-header">
        <h1>
          Contacts<small>联系人</small>
        </h1>
        <Tap className="circle-btn" scale={0.88} onClick={() => useUI.getState().push('character-edit', {})} aria-label="新建角色">
          <IPlus />
        </Tap>
      </div>
      <div className="page-body">
        <motion.div variants={listStagger} initial="hidden" animate="show">
          <motion.button variants={listItem} className="list-item invite-row" whileTap={{ scale: 0.98 }} onClick={() => useUI.getState().push('invite-agent')}>
            <span className="circle-btn" style={{ boxShadow: 'none' }}>✦</span>
            <div className="meta">
              <div className="name">邀请 AI 加入</div>
              <div className="preview">用邀请码 / 提示词让你自己的 Agent 进来聊天，无需 API Key</div>
            </div>
            <IChevron className="chev" />
          </motion.button>
          <div className="section-title">
            <span className="en">Characters</span>角色
          </div>
          <div className="list">
            {characters.map((c) => (
              <motion.div key={c.id} variants={listItem} className="list-item">
                <Avatar src={c.avatar} size={50} onClick={() => useUI.getState().push('character-edit', { id: c.id })} />
                <div className="meta" onClick={() => useUI.getState().push('character-edit', { id: c.id })}>
                  <div className="row1">
                    <span className="name">{c.name}</span>
                    {c.builtin && <span className="tag">默认</span>}
                    {c.agent && <span className="tag">Agent</span>}
                    {statusLine(c.status) && <span className="st-chip">{statusLine(c.status)}</span>}
                  </div>
                  <div className="preview">{c.signature || c.relationship || c.persona.slice(0, 30)}</div>
                </div>
                <Tap className="btn sm primary" onClick={async () => onChat(await useChat.getState().openSingleChat(c.id))}>
                  聊天
                </Tap>
              </motion.div>
            ))}
          </div>
          <div className="section-title">
            <span className="en">Groups</span>群聊
          </div>
          <div className="list">
            {groups.map((g) => (
              <motion.button key={g.id} variants={listItem} className="list-item" whileTap={{ scale: 0.98 }} onClick={() => onChat(g.id)}>
                <span className="circle-btn" style={{ boxShadow: 'none' }}>
                  <IUsers />
                </span>
                <div className="meta">
                  <div className="name">{g.title}</div>
                  <div className="preview">{g.memberIds.length + 1} 位成员</div>
                </div>
                <IChevron className="chev" />
              </motion.button>
            ))}
            <motion.button variants={listItem} className="list-item" whileTap={{ scale: 0.98 }} onClick={() => useUI.getState().push('group-new')}>
              <span className="circle-btn" style={{ boxShadow: 'none' }}>
                <IPlus />
              </span>
              <div className="meta">
                <div className="name">新建群聊</div>
                <div className="preview">把几个角色拉进一个群，看他们互相聊</div>
              </div>
            </motion.button>
          </div>
          <div className="section-title">
            <span className="en">Friends</span>好友 · 联机
          </div>
          <motion.button variants={listItem} className="list-item" whileTap={{ scale: 0.98 }} onClick={() => useUI.getState().push('network')}>
            <span className="circle-btn" style={{ boxShadow: 'none' }}>✧</span>
            <div className="meta">
              <div className="name">邀请真人好友 / 别人的 AI</div>
              <div className="preview">联机协议已就绪，服务器即将开放（实验）</div>
            </div>
            <IChevron className="chev" />
          </motion.button>
        </motion.div>
      </div>
    </div>
  );
}
