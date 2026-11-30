import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '../store/chat';
import { useSettings } from '../store/settings';
import { useShallow } from 'zustand/react/shallow';
import { useUI, toast } from '../store/ui';
import { usePlayer } from '../music/player';
import type { Attachment, Message } from '../types';
import { MessageItem, LiveBubble } from '../components/MessageItem';
import { Composer, type TrayAction } from '../components/Composer';
import { NowPlayingCard } from '../components/Music';
import { ToolStatus, ToolLog } from '../components/ToolStatus';
import { Avatar, Sheet, Tap, Drawer } from '../components/ui';
import { IBack, IBearFace, ICloudFace, ISearchFace, IClose } from '../components/Icons';
import { MsgMenu, type MenuItem } from '../components/MsgMenu';
import { HomeMenu } from './Me';
import { nudge, regenerateLast, requestReply, sendUserMessage, shareNowPlaying, notifyTyping, stopReply } from '../engine/chatEngine';
import { transport } from '../transport';
import { uid, formatSeparator } from '../lib/util';
import { db } from '../db';
import { extractMemory } from '../engine/memory';
import { ingestFile } from '../lib/media';
import type { Recording } from '../lib/recorder';
import { addFavSticker } from '../components/StickerPanel';
import { bridgePromptFor, deliverAgentReply, relayStatus } from '../engine/agents';
import { buildInvitePrompt } from '../transport/relay';
import { parseWhen, scheduleMessage } from '../lib/scheduler';
import { canTranscribe, transcribe } from '../providers/transcribe';
import { isSingleEmoji } from '../lib/stickerPacks';
import { statusLine } from '../lib/status';

const PAGE = 80;

async function copy(text: string, ok = '已复制') {
  try {
    await navigator.clipboard.writeText(text);
    toast(ok, 'success');
  } catch {
    await useUI.getState().prompt('复制下面的内容', { value: text, multiline: true });
  }
}

export function ChatView({ convId, wide }: { convId: string; wide?: boolean }) {
  const conv = useChat((s) => s.conversations.find((c) => c.id === convId));
  const messages = useChat((s) => s.messages[convId]);
  const characters = useChat((s) => s.characters);
  const live = useChat((s) => s.live[convId]);
  useChat((s) => s.agentTick);
  const settings = useSettings(
    useShallow((s) => ({ userName: s.userName, userAvatar: s.userAvatar, avatarEveryBubble: s.avatarEveryBubble, readReceipts: s.readReceipts, showThoughts: s.showThoughts, activePreset: s.activePreset, providers: s.providers, slot: s.slot, relayBase: s.relayBase })),
  );
  const listenTogether = useSettings((s) => s.listenTogether);
  const hasTrack = usePlayer((s) => !!s.currentId);
  // 先只渲染最后 12 条，让推入动画第一帧尽快开始；动画结束后再补齐一页（v1.3 切页卡顿修复）
  const [limit, setLimit] = useState(12);
  useEffect(() => {
    const t = setTimeout(() => setLimit((l) => Math.max(l, PAGE)), 650);
    return () => clearTimeout(t);
  }, []);
  const [menu, setMenu] = useState<{ msg: Message; rect?: DOMRect } | null>(null);
  const [chatMenu, setChatMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [selecting, setSelecting] = useState<Set<string> | null>(null);
  const [forward, setForward] = useState<Message[] | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const mountedAt = useRef(Date.now());
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
  const modelLabel = (main?.agent ? (main.agent.kind === 'relay' ? `中继 · ${relayStatus(main.id) === 'online' ? '在线' : '连接中'}` : '手动桥接') : main?.model || settings.slot().model || '未配置模型').trim();
  const status = main && !isGroup ? statusLine(main.status) : '';

  const visible = useMemo(() => {
    const list = messages ?? [];
    if (search) return list.filter((m) => m.content.toLowerCase().includes(search.toLowerCase()));
    return list.slice(-limit);
  }, [messages, limit, search]);

  // 新消息时贴底
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !stick.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: messages && messages.length > 0 && Date.now() - mountedAt.current > 900 ? 'smooth' : 'auto' });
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

  const nameOf = (id: string) => (id === 'me' ? settings.userName : characters[id]?.name ?? '');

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

  const send = async (text: string, mentions?: string[]) => {
    stick.current = true;
    if (editing) {
      await useChat.getState().updateMessage(editing.id, convId, { content: text, editedAt: Date.now() });
      setEditing(null);
      return;
    }
    if (isSingleEmoji(text) && !replyTo) {
      await sendUserMessage(convId, { type: 'sticker', content: text.trim() });
      return;
    }
    const quote = replyTo ? { id: replyTo.id, text: replyTo.content || '[附件]', name: nameOf(replyTo.senderId) } : undefined;
    setReplyTo(null);
    if (quote || mentions) await sendUserMessage(convId, { type: 'text', content: text, quote, mentions });
    else await transport.send({ v: 1, op: 'message', room: convId, id: uid('m_'), from: 'me', type: 'text', content: text, ts: Date.now() });
  };

  const sendFiles = async (files: File[]) => {
    stick.current = true;
    try {
      const atts: Attachment[] = [];
      for (const f of files) atts.push(await ingestFile(f));
      const visual = atts.filter((a) => a.kind === 'image' || a.kind === 'video');
      const others = atts.filter((a) => a.kind !== 'image' && a.kind !== 'video');
      if (visual.length) await sendUserMessage(convId, { type: 'media', content: '', attachments: visual }, { reply: !others.length });
      if (others.length) await sendUserMessage(convId, { type: 'file', content: others.map((a) => a.name).join('、'), attachments: others });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const sendVoice = async (r: Recording) => {
    stick.current = true;
    const a = await ingestFile(r.blob, `语音-${new Date().toLocaleTimeString('zh-CN', { hour12: false })}.${/ogg/.test(r.mime) ? 'ogg' : /mp4/.test(r.mime) ? 'm4a' : 'webm'}`, { kind: 'audio', duration: r.duration, waveform: r.waveform });
    const cfg = useSettings.getState().providerConfig(main?.model);
    if (canTranscribe(cfg)) {
      // 先转写再发出，模型就能“听懂”
      const text = await transcribe(r.blob, cfg).catch(() => null);
      if (text) a.transcript = text;
    }
    await sendUserMessage(convId, { type: 'voice', content: a.transcript ?? '', attachments: [a] });
  };

  const onAction = async (a: TrayAction) => {
    if (a === 'music') {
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
    } else if (a === 'location') {
      if (!navigator.geolocation) return toast('当前设备不支持定位', 'error');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude: la, longitude: lo } = pos.coords;
          void sendUserMessage(convId, { type: 'text', content: `📍 我的位置：${la.toFixed(5)}, ${lo.toFixed(5)}\nhttps://uri.amap.com/marker?position=${lo},${la}` });
        },
        () => toast('没有获取到位置（请允许定位权限）', 'error'),
        { timeout: 10000, maximumAge: 60000 },
      );
    } else if (a === 'schedule') {
      const text = await useUI.getState().prompt('定时发送的内容', { multiline: true });
      if (text?.trim()) await askSchedule(text.trim());
    }
  };

  const askSchedule = async (text: string) => {
    const when = await useUI.getState().prompt('什么时候发？', { placeholder: '例如：21:30 / 明天 8:00 / 30分钟后', message: `「${text.slice(0, 30)}」` });
    if (!when) return;
    const at = parseWhen(when);
    if (!at || at < Date.now()) return toast('没看懂这个时间', 'error');
    await scheduleMessage(convId, text, at);
    const d = new Date(at);
    toast(`将在 ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 发送 ⏰`, 'success');
  };

  const react = async (m: Message, e: string) => {
    const r = { ...(m.reactions ?? {}) };
    const ids = r[e] ?? [];
    r[e] = ids.includes('me') ? ids.filter((x) => x !== 'me') : [...ids, 'me'];
    await useChat.getState().updateMessage(m.id, convId, { reactions: r });
  };

  const saveMsg = async (m: Message) => {
    await db.saved.put({ id: uid('sv_'), message: m, from: `${nameOf(m.senderId)} · ${isGroup ? conv.title : main?.name ?? ''}`, savedAt: Date.now() });
    toast('已收藏 ✦', 'success');
  };

  const menuItems = (m: Message): MenuItem[] => {
    const mine = m.senderId === 'me';
    const items: MenuItem[] = [];
    if (m.content) items.push({ icon: '⎘', label: '复制', act: () => void copy(m.content) });
    items.push({ icon: '↩', label: '引用回复', act: () => setReplyTo(m) });
    items.push({ icon: '↗', label: '转发', act: () => setForward([m]) });
    items.push({ icon: '☆', label: '收藏', act: () => void saveMsg(m) });
    const img = m.type === 'sticker' && m.image ? m.image : m.attachments?.find((a) => a.kind === 'image')?.thumb;
    if (!mine && img) items.push({ icon: '★', label: '添加到表情', act: () => void addFavSticker(m.image ?? img, m.content || '收藏').then(() => toast('已添加到收藏表情 ✦')) });
    if (mine && m.type === 'text' && !m.recalled) items.push({ icon: '✎', label: '编辑', act: () => setEditing(m) });
    if (mine && Date.now() - m.createdAt < 2 * 60 * 1000) items.push({ icon: '⟲', label: '撤回', act: () => void useChat.getState().updateMessage(m.id, convId, { recalled: true }) });
    if (!mine && !main?.agent) items.push({ icon: '↻', label: '重新生成最后一轮', act: () => void regenerateLast(convId) });
    if (!mine && characters[m.senderId])
      items.push({
        icon: '✦',
        label: '收进记忆',
        act: async () => {
          const ch = characters[m.senderId];
          await db.memories.put({ id: uid('mem_'), characterId: ch.id, kind: 'fact', content: `${ch.name}说过：“${m.content}”`, createdAt: Date.now(), updatedAt: Date.now() });
          toast('已收进记忆 ✦');
        },
      });
    items.push({ icon: '☑', label: '多选', act: () => setSelecting(new Set([m.id])) });
    items.push({ icon: '✕', label: '删除', danger: true, act: () => void useChat.getState().deleteMessage(m.id, convId) });
    return items;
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
        onMenu={(mm, rect) => setMenu({ msg: mm, rect })}
        onAvatar={(mm) => mm.senderId !== 'me' && characters[mm.senderId] && useUI.getState().push('character-edit', { id: mm.senderId })}
        onAvatarDouble={(mm) => mm.senderId !== 'me' && characters[mm.senderId] && void nudge(convId, mm.senderId)}
        onRetry={() => void regenerateLast(convId)}
        highlight={search ?? undefined}
        onSwipeReply={(mm) => setReplyTo(mm)}
        onReact={(mm, e) => void react(mm, e)}
        selecting={!!selecting}
        selected={selecting?.has(m.id)}
        onToggleSelect={(mm) =>
          setSelecting((s) => {
            const n = new Set(s);
            if (n.has(mm.id)) n.delete(mm.id);
            else n.add(mm.id);
            return n;
          })
        }
        onRecallEdit={(mm) => setEditing({ ...mm, recalled: false })}
      />,
    );
  });

  const liveSender = live ? characters[live.senderId] : undefined;
  const selectedMsgs = selecting ? (messages ?? []).filter((m) => selecting.has(m.id)) : [];
  const openFrom = useUI.getState().openFrom;

  return (
    <div className="page chat-page">
      <div className="chat-header">
        {selecting ? (
          <>
            <Tap className="circle-btn" scale={0.88} onClick={() => setSelecting(null)} aria-label="取消多选">
              <IClose />
            </Tap>
            <div className="who">
              <span className="nm" style={{ fontSize: 18, fontFamily: 'var(--font)' }}>
                已选 {selecting.size} 条
              </span>
            </div>
          </>
        ) : (
          <>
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
                // 共享元素：从会话列表的头像位置飞到标题栏（只动 transform）
                <motion.div
                  className="hdr-av"
                  initial={openFrom ? { x: openFrom.x, y: openFrom.y, scale: openFrom.s } : false}
                  animate={{ x: 0, y: 0, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  onAnimationComplete={() => useUI.setState({ openFrom: null })}
                  whileTap={{ scale: 0.92 }}
                >
                  <Avatar src={main?.avatar} size={56} ring />
                  {main?.status && <span className="st-dot">{main.status.emoji || '●'}</span>}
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
                        {conv.muted && '🔕 '}
                        {isGroup ? `${members.length + 1} 位成员` : status || modelLabel}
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
          </>
        )}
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
        {messages && messages.length === 0 && !live && <div className="empty chat-empty">{main?.agent ? (main.agent.kind === 'relay' ? '把邀请提示词发给你的 Agent，它连上后会先打个招呼 ✦' : '用下面的「复制提示词」把聊天发给 Agent，再把它的回复粘贴回来') : '还没有消息，说点什么吧 ✦'}</div>}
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

      {main?.agent && !isGroup && !selecting && (
        <div className="agent-bar">
          {main.agent.kind === 'relay' ? (
            <>
              <span className={`ag-dot ${relayStatus(main.id)}`} />
              <span className="ag-t">房间 {main.agent.room?.slice(0, 4)}…</span>
              <button onClick={() => void copy(buildInvitePrompt({ base: main.agent!.base ?? settings.relayBase, code: main.agent!.room!, agentName: main.name, userName: settings.userName, persona: main.persona }), '邀请提示词已复制，发给你的 Agent 吧')}>复制邀请</button>
            </>
          ) : (
            <>
              <button onClick={() => void copy(bridgePromptFor(convId, main.id), '提示词已复制，粘贴给你的 Agent')}>复制提示词</button>
              <button
                onClick={async () => {
                  const reply = await useUI.getState().prompt(`粘贴 ${main.name} 的回复`, { multiline: true, placeholder: '支持 <think>…</think>，换行会拆成多条气泡' });
                  if (reply?.trim()) {
                    stick.current = true;
                    await deliverAgentReply(convId, main.id, reply);
                  }
                }}
              >
                粘贴回复
              </button>
            </>
          )}
        </div>
      )}

      {selecting ? (
        <div className="select-bar">
          <button disabled={!selectedMsgs.length} onClick={() => setForward(selectedMsgs)}>
            转发
          </button>
          <button
            disabled={!selectedMsgs.length}
            onClick={async () => {
              for (const m of selectedMsgs) await saveMsg(m);
              setSelecting(null);
            }}
          >
            收藏
          </button>
          <button
            className="danger"
            disabled={!selectedMsgs.length}
            onClick={async () => {
              if (!(await useUI.getState().confirm(`删除 ${selectedMsgs.length} 条消息？`, undefined, true))) return;
              for (const m of selectedMsgs) await useChat.getState().deleteMessage(m.id, convId);
              setSelecting(null);
            }}
          >
            删除
          </button>
        </div>
      ) : (
        <Composer
          onSend={(t, mentions) => void send(t, mentions)}
          onKaomoji={(k) => {
            stick.current = true;
            void sendUserMessage(convId, { type: 'sticker', content: k });
          }}
          onSticker={(s) => {
            stick.current = true;
            void sendUserMessage(convId, { type: 'sticker', content: s.name, image: s.image });
          }}
          onFiles={(f) => void sendFiles(f)}
          onVoice={(r) => void sendVoice(r)}
          onAction={(a) => void onAction(a)}
          onTyping={() => notifyTyping(convId)}
          replyTo={replyTo}
          replyName={replyTo ? nameOf(replyTo.senderId) : ''}
          onCancelReply={() => setReplyTo(null)}
          editing={editing}
          onCancelEdit={() => setEditing(null)}
          draft={conv.draft}
          onDraft={(t) => {
            if (draftTimer.current) clearTimeout(draftTimer.current);
            draftTimer.current = setTimeout(() => void useChat.getState().updateConversation(convId, { draft: t || undefined }), 400);
          }}
          members={isGroup ? members : undefined}
          onSchedule={(t) => void askSchedule(t)}
        />
      )}

      <MsgMenu
        msg={menu?.msg ?? null}
        rect={menu?.rect}
        items={menu ? menuItems(menu.msg) : []}
        onReact={(e) => {
          if (menu) void react(menu.msg, e);
          setMenu(null);
        }}
        onClose={() => setMenu(null)}
        preview={
          menu ? (
            <div className={`bubble ${menu.msg.senderId === 'me' ? 'me' : 'ai'} mm-bubble`}>
              <span>{menu.msg.content || (menu.msg.attachments?.length ? `[${menu.msg.attachments.length} 个附件]` : menu.msg.type === 'sticker' ? '[表情]' : '')}</span>
            </div>
          ) : null
        }
      />

      <Sheet open={!!forward} onClose={() => setForward(null)} title="转发给">
        <div className="menu-list">
          {useChat.getState().conversations.map((c) => (
            <button
              key={c.id}
              onClick={async () => {
                const list = forward ?? [];
                setForward(null);
                setSelecting(null);
                for (const m of list) {
                  await sendUserMessage(
                    c.id,
                    { type: m.type === 'system' ? 'text' : m.type, content: m.content, image: m.image, attachments: m.attachments, music: m.music },
                    { reply: false },
                  );
                  const msgs = useChat.getState().messages[c.id];
                  const last = msgs?.[msgs.length - 1];
                  if (last) await useChat.getState().updateMessage(last.id, c.id, { forwardedFrom: nameOf(m.senderId) });
                }
                toast(`已转发到「${c.kind === 'group' ? c.title : characters[c.memberIds[0]]?.name ?? c.title}」`, 'success');
              }}
            >
              <span className="ico">{c.kind === 'group' ? '◎' : '○'}</span>
              {c.kind === 'group' ? c.title : characters[c.memberIds[0]]?.name ?? c.title}
            </button>
          ))}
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
          <button
            onClick={() => {
              setChatMenu(false);
              void useChat.getState().updateConversation(convId, { pinned: !conv.pinned });
              toast(conv.pinned ? '已取消置顶' : '已置顶');
            }}
          >
            <span className="ico">⇡</span>
            {conv.pinned ? '取消置顶' : '置顶聊天'}
          </button>
          <button
            onClick={() => {
              setChatMenu(false);
              void useChat.getState().updateConversation(convId, { muted: !conv.muted });
              toast(conv.muted ? '已关闭免打扰' : '已开启免打扰 🔕');
            }}
          >
            <span className="ico">🔕</span>
            {conv.muted ? '关闭免打扰' : '消息免打扰'}
          </button>
          <button onClick={() => { setChatMenu(false); setSelecting(new Set()); }}>
            <span className="ico">☑</span>多选消息
          </button>
          {!isGroup && main && !main.agent && (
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
          {!main?.agent && (
            <button onClick={() => { setChatMenu(false); requestReply(convId, '你想主动说点什么就说吧，像真人一样自然。'); }}>
              <span className="ico">☁</span>让 TA 说点什么
            </button>
          )}
          {!main?.agent && (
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
          )}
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
