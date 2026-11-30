import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { db } from '../db';
import type { SavedItem } from '../types';
import { SubPage, Card } from './Settings';
import { Empty, Tap } from '../components/ui';
import { describeForAgent } from '../engine/mediaText';
import { useUI, toast } from '../store/ui';
import { MediaGrid } from '../components/Media';

/** 收藏（Saved Messages） */
export function SavedPage() {
  const [items, setItems] = useState<SavedItem[]>([]);
  const [q, setQ] = useState('');
  const load = () => void db.saved.orderBy('savedAt').reverse().toArray().then(setItems);
  useEffect(load, []);
  const list = items.filter((i) => !q || describeForAgent(i.message).includes(q) || i.from.includes(q));
  return (
    <SubPage title="收藏" en="Saved">
      <input className="input" style={{ margin: '0 0 12px' }} placeholder="搜索收藏" value={q} onChange={(e) => setQ(e.target.value)} />
      {list.length === 0 ? (
        <Empty kao="(｡•̀ᴗ-)✧">长按任意消息 →「收藏」，就会出现在这里</Empty>
      ) : (
        list.map((i) => (
          <Card key={i.id}>
            <motion.div className="saved-item" layout>
              <div className="saved-from">
                {i.from} · {new Date(i.savedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </div>
              {i.message.type === 'media' ? <MediaGrid msg={i.message} /> : i.message.type === 'sticker' && i.message.image ? <img src={i.message.image} alt="" style={{ width: 96 }} /> : <div className="saved-text">{describeForAgent(i.message)}</div>}
              <div className="btn-row" style={{ padding: '8px 0 0' }}>
                {i.message.content && (
                  <Tap className="btn sm" onClick={() => void navigator.clipboard?.writeText(i.message.content).then(() => toast('已复制'))}>
                    复制
                  </Tap>
                )}
                <Tap
                  className="btn sm danger"
                  onClick={async () => {
                    if (!(await useUI.getState().confirm('取消收藏？'))) return;
                    await db.saved.delete(i.id);
                    load();
                  }}
                >
                  删除
                </Tap>
              </div>
            </motion.div>
          </Card>
        ))
      )}
    </SubPage>
  );
}
