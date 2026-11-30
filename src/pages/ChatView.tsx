import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '../store/chat';
import { useSettings } from '../store/settings';
import { useUI, toast } from '../store/ui';
import { usePlayer } from '../music/player';
import type { Message } from '../types';
import { MessageItem, LiveBubble } from '../components/MessageItem';
import { Composer, type TrayAction } from '../components/Composer';
import { NowPlayingCard } from '../components/Music';
import { ToolStatus, ToolLog } from '../components/ToolStatus';
import { Avatar, Sheet, Tap, Drawer } from '../components/ui';
import { IBack, IBearFace, ICloudFace, ISearchFace, IClose } from '../components/Icons';
import { HomeMenu } from './Me';
import { nudge, regenerateLast, requestReply, sendUserMessage, shareNowPlaying, notifyTyping, stopReply } from '../engine/chatEngine';
import { transport } from '../transport';
import { pickFiles, resizeImage, uid } from '../lib/util';
import { formatSeparator } from '../lib/util';
import { db } from '../db';
import { extractMemory } from '../engine/memory';

const PAGE = 80;

export function ChatView({ convId, wide }: { convId: string; wide?: boolean }) {
  const conv = useChat((s) => s.conversations.find((c) => c.id === convId));
  const messages = useChat((s) => s.messages[convId]);
  const characters = useChat((s) => s.characters);
  const live = useChat((s) => s.live[convId]);
  const settings = useSettings();
  const listenTogether = useSettings((s) => s.listenTogether);
  const hasTrack = usePlayer((s) => !!s.currentId);
  const [limit, setLimit] = useState(PAGE);
  const [menuMsg, setMenuMsg] = useState<Message | null>(null);
  const [chatMenu, setChatMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const mountedAt = useRef(Date.now());

  useEffect(() => {
    void useChat.getState().loadMessages(convId);
    useChat.getState().setActive(convId);
    return () => {
      if (useChat.getState().activeConvId === convId) useChat.getState().setActive(null);
    };
  }, [convId]);

  const members = useMemo(() => (conv?.memberIds ?? []).map((id) => characters[id]).filter(Boolean), [conv, characters]);
  const main = members[0];
  const isGroup = conv?.kind === 'group';
  const modelLabel = (main?.model || settings.slot().model || '未配置模型').trim();

  const visible = useMemo(() => {
    const list = messages ?? [];
    if (search) return list.filter((m) => m.content.toLowerCase().includes(search.toLowerCase()));
    return list.slice(-limit);
  }, [messages, limit, search]);

  // 新消息时贴底
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !stick.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: messages && messages.length > 0 && Date.now() - mountedAt.current > 600 ? 'smooth' : 'auto' });
  }, [visible.length, live?.partial, live?.typing, live?.thinkingText ? 1 : 0, live?.tool?.active]);

  const toolCalls = useMemo(() => {
    if (!toolsOpen) return [];
    return (messages ?? []).flatMap((m) => m.thought?.tools ?? []).sort((a, b) => b.at - a.at).slice(0, 80);
  }, [messages, toolsOpen]);

  // 键盘弹出时保持在底部
  useEffect(() => {
    const onResize = () => {
      const el = listRef.current;
      if (el && stick.current) el.scrollTop = el.scrollHeight;
    };
    window.visualViewport?.addEventListener('resize', onResize);
    return () => window.visualViewport?.removeEventListener('resize', onResize);
  }, []);

  if (!conv) return <div className="placeholder">会话不存在</div>;

  const onScroll = () => {
    const el = listRef.current!;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 40 && messages && limit < messages.length && !search) {
      const prevH = el.scrollHeight;
      setLimit((l) => l + PAGE);
      requestAnimationFrame(() => {
        el.scrollTop = el.scrollHeight - prevH;
      });
    }
  };

  const send = async (text: string) => {
    stick.current = true;
    const quote = replyTo ? { id: replyTo.id, text: replyTo.content, name: replyTo.senderId === 'me' ? settings.userName : characters[replyTo.senderId]?.name ?? '' } : undefined;
    setReplyTo(null);
    if (quote) await sendUserMessage(convId, { type: 'text', content: text, quote });
    else await transport.send({ v: 1, op: 'message', room: convId, id: uid('m_'), from: 'me', type: 'text', content: text, ts: Date.now() });
  };

  const onAction = async (a: TrayAction) => {
    if (a === 'image') {
      const [f] = await pickFiles('image/*');
      if (!f) return;
      try {
        const img = await resizeImage(f, 1024, 0.82);
        stick.current = true;
        await sendUserMessage(convId, { type: 'image', content: '', image: img });
      } catch (e) {
        toast((e as Error).message, 'error');
      }
    } else if (a === 'music') {
      if (usePlayer.getState().currentId) {
        useSettings.getState().set({ listenTogether: true });
        await shareNowPlaying(convId, true);
      } else {
        toast('先在音乐页导入或选择一首歌吧 ♪');
        useUI.getState().push('music');
      }
    } else if (a === 'nudge') {
      if (main) await nudge(convId, main.id);
    } else if (a === 'call') {
      if (main) useUI.getState().push('call', { convId, characterId: main.id });
    } else if (a === 'stickers-manage') {
      useUI.getState().push('settings-chat', { focus: 'stickers' });
    }
  };

  // 分组：连续同一发送者为一组；超过 10 分钟显示时间分隔
  const rows: React.ReactNode[] = [];
  let lastMeIdx = -1;
  visible.forEach((m, i) => {
    if (m.senderId === 'me') lastMeIdx = i;
  });
  visible.forEach((m, i) => {
    const prev = visible[i - 1];
    const next = visible[i + 1];
    if (!prev || m.createdAt - prev.createdAt > 10 * 60 * 1000) {
      rows.push(
        <div className="time-sep" key={'sep' + m.id}>
          {formatSeparator(m.createdAt)}
        </div>,
      );
    }
    const firstOfGroup = !prev || prev.senderId !== m.senderId || prev.type === 'system' || m.createdAt - prev.createdAt > 10 * 60 * 1000;
    const lastOfGroup = !next || next.senderId !== m.senderId || next.type === 'system';
    const showAvatar = settings.avatarEveryBubble || firstOfGroup;
    let receipt: string | undefined;
    if (i === lastMeIdx && settings.readReceipts && m.senderId === 'me') receipt = m.status === 'read' ? '已读' : '送达';
    rows.push(
      <MessageItem
        key={m.id}
        msg={m}
        sender={characters[m.senderId]}
        userAvatar={settings.userAvatar}
        showAvatar={showAvatar}
        showTime={firstOfGroup}
        showName={isGroup && firstOfGroup}
        tail={lastOfGroup}
        receipt={receipt}
        animateIn={m.createdAt > mountedAt.current}
        onMenu={setMenuMsg}
        onAvatar={(mm) => mm.senderId !== 'me' && characters[mm.senderId] && void nudge(convId, mm.senderId)}
        onRetry={() => void regenerateLast(convId)}
        highlight={search ?? undefined}
      />,
    );
  });

  const liveSender = live ? characters[live.senderId] : undefined;

  return (
    <div className="page chat-page">
      <div className="chat-header">
        {!wide && (
          <Tap className="icon-btn" scale={0.85} onClick={() => useUI.getState().pop()} aria-label="返回" style={{ marginLeft: -8, width: 30 }}>
            <IBack />
          </Tap>
        )}
        <Tap className="circle-btn" scale={0.88} onClick={() => setDrawer(true)} aria-label="主界面">
          <ICloudFace />
        </Tap>
        <div className="who" onClick={() => main && !isGroup && useUI.getState().push('character-edit', { id: main.id })}>
          {isGroup ? (
            <div className="avatar-stack" style={{ width: 56, height: 56 }}>
              {members.slice(0, 3).map((c, i) => (
                <Avatar key={c.id} src={c.avatar} size={i === 0 ? 40 : 30} className="" />
              ))}
            </div>
          ) : (
            <motion.div whileTap={{ scale: 0.92 }}>
              <Avatar src={main?.avatar} size={56} ring />
            </motion.div>
          )}
          <div className="names">
            <span className="nm">{isGroup ? conv.title : main?.name ?? conv.title}</span>
            <span className="md">
              <AnimatePresence mode="wait" initial={false}>
                {live ? (
                  <motion.span key="t" className="typing-text" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
                    {live.thinkingText && !live.thinkingDone ? `${liveSender?.name ?? ''} 正在思考…` : `${isGroup ? liveSender?.name + ' ' : ''}正在输入…`}
                  </motion.span>
                ) : (
                  <motion.span key="m" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }} style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                    {isGroup ? `${members.length + 1} 位成员` : modelLabel}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          </div>
        </div>
        <div className="pill-group">
          <Tap className="icon-btn" scale={0.85} onClick={() => setSearch((s) => (s === null ? '' : null))} aria-label="搜索">
            <ISearchFace />
          </Tap>
          <span className="sep" />
          <Tap className="icon-btn" scale={0.85} onClick={() => setChatMenu(true)} aria-label="菜单">
            <IBearFace />
          </Tap>
        </div>
      </div>

      <AnimatePresence>
        {search !== null && (
          <motion.div className="search-bar" initial={{ opacity: 0, height: 0, marginBottom: 0 }} animate={{ opacity: 1, height: 44, marginBottom: 8 }} exit={{ opacity: 0, height: 0, marginBottom: 0 }}>
            <ISearchFace />
            <input autoFocus placeholder="搜索聊天记录" value={search} onChange={(e) => setSearch(e.target.value)} />
            <button onClick={() => setSearch(null)} className="icon-btn" style={{ width: 28, height: 28 }}>
              <IClose />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>{listenTogether && hasTrack && <NowPlayingCard />}</AnimatePresence>

      <div className="msg-list" ref={listRef} onScroll={onScroll}>
        {messages && limit < messages.length && !search && (
          <button className="load-more" onClick={() => setLimit((l) => l + PAGE)}>
            查看更早的消息
          </button>
        )}
        {rows}
        {search && visible.length === 0 && <div className="empty">没有找到相关消息</div>}
        {live && !search && (
          <LiveBubble
            sender={liveSender}
            partial={live.partial}
            typing={live.typing}
            thinkingText={live.thinkingText}
            thinkStartedAt={live.thinkStartedAt}
            thinkingDone={live.thinkingDone}
            showThought={settings.showThoughts}
          />
        )}
        {!search && <ToolStatus tool={live?.tool} />}
      </div>

      <Composer
        onSend={send}
        onKaomoji={(k) => {
          stick.current = true;
          void sendUserMessage(convId, { type: 'sticker', content: k });
        }}
        onSticker={(s) => {
          stick.current = true;
          void sendUserMessage(convId, { type: 'sticker', content: s.name, image: s.image });
        }}
        onAction={(a) => void onAction(a)}
        onTyping={() => notifyTyping(convId)}
        replyTo={replyTo}
        replyName={replyTo ? (replyTo.senderId === 'me' ? settings.userName : characters[replyTo.senderId]?.name) : ''}
        onCancelReply={() => setReplyTo(null)}
      />

      <Sheet open={!!menuMsg} onClose={() => setMenuMsg(null)}>
        <div className="menu-list">
          {menuMsg?.content && (
            <button
              onClick={() => {
                void navigator.clipboard?.writeText(menuMsg.content).then(() => toast('已复制'), () => toast('复制失败', 'error'));
                setMenuMsg(null);
              }}
            >
              <span className="ico">⎘</span>复制
            </button>
          )}
          <button
            onClick={() => {
              setReplyTo(menuMsg);
              setMenuMsg(null);
            }}
          >
            <span className="ico">❝</span>引用回复
          </button>
          {menuMsg && menuMsg.senderId !== 'me' && (
            <button
              onClick={() => {
                setMenuMsg(null);
                void regenerateLast(convId);
              }}
            >
              <span className="ico">↻</span>重新生成最后一轮
            </button>
          )}
          {menuMsg && menuMsg.senderId !== 'me' && (
            <button
              onClick={async () => {
                const m = menuMsg;
                setMenuMsg(null);
                const ch = characters[m.senderId];
                if (!ch) return;
                await db.memories.put({ id: uid('mem_'), characterId: ch.id, kind: 'fact', content: `${ch.name}说过：“${m.content}”`, createdAt: Date.now(), updatedAt: Date.now() });
                toast('已收进记忆 ✦');
              }}
            >
              <span className="ico">✦</span>收进记忆
            </button>
          )}
          <button
            className="danger"
            onClick={async () => {
              const m = menuMsg!;
              setMenuMsg(null);
              await useChat.getState().deleteMessage(m.id, convId);
            }}
          >
            <span className="ico">✕</span>删除
          </button>
        </div>
      </Sheet>

      <Sheet open={chatMenu} onClose={() => setChatMenu(false)}>
        <div className="menu-list">
          <button
            onClick={() => {
              const v = !useSettings.getState().listenTogether;
              useSettings.getState().set({ listenTogether: v });
              setChatMenu(false);
              if (v && usePlayer.getState().currentId) void shareNowPlaying(convId, true);
              else toast(v ? '已开启一起听，去音乐页放一首歌吧 ♪' : '已关闭一起听');
            }}
          >
            <span className="ico">♪</span>
            {listenTogether ? '关闭一起听' : '一起听歌'}
          </button>
          {!isGroup && main && (
            <button onClick={() => { setChatMenu(false); useUI.getState().push('call', { convId, characterId: main.id }); }}>
              <span className="ico">☏</span>语音通话
            </button>
          )}
          {main && (
            <button onClick={() => { setChatMenu(false); useUI.getState().push('memory', { characterId: main.id }); }}>
              <span className="ico">✦</span>记忆星河
            </button>
          )}
          {!isGroup && main && (
            <button onClick={() => { setChatMenu(false); useUI.getState().push('character-edit', { id: main.id }); }}>
              <span className="ico">✎</span>角色设定
            </button>
          )}
          <button onClick={() => { setChatMenu(false); setToolsOpen(true); }}>
            <span className="ico">⚙</span>工具调用日志
          </button>
          <button onClick={() => { setChatMenu(false); requestReply(convId, '你想主动说点什么就说吧，像真人一样自然。'); }}>
            <span className="ico">☁</span>让 TA 说点什么
          </button>
          <button
            onClick={async () => {
              setChatMenu(false);
              toast('正在整理记忆…');
              try {
                const n = await extractMemory(convId, true);
                toast(n ? `新记住了 ${n} 件事 ✦` : '没有发现新的事情', 'success');
              } catch (e) {
                toast((e as Error).message, 'error');
              }
            }}
          >
            <span className="ico">❀</span>立即整理记忆
          </button>
          <button onClick={() => { setChatMenu(false); useUI.getState().push('settings-appearance'); }}>
            <span className="ico">◐</span>主题与背景
          </button>
          <button
            className="danger"
            onClick={async () => {
              setChatMenu(false);
              if (await useUI.getState().confirm('清空聊天记录？', '记忆不会被删除。', true)) {
                stopReply(convId);
                await useChat.getState().clearConversation(convId);
              }
            }}
          >
            <span className="ico">✕</span>清空聊天记录
          </button>
        </div>
      </Sheet>

      <Sheet open={toolsOpen} onClose={() => setToolsOpen(false)} scriptTitle="tools">
        <div className="tools-panel">
          {toolCalls.length ? <ToolLog calls={toolCalls} showTime /> : <div className="empty">还没有工具调用记录。TA 定提醒、记事情、听歌、看你那边的状态时都会记在这里。</div>}
        </div>
      </Sheet>

      <Drawer open={drawer} onClose={() => setDrawer(false)}>
        <HomeMenu onNavigate={() => setDrawer(false)} />
      </Drawer>
    </div>
  );
}
