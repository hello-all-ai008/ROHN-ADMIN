import { useEffect, useRef, useState } from 'react';
import { useRace } from '../context/RaceContext';

export default function PwaUpdatePrompt() {
  const { pendingSyncQueue, deadLetterQueue, showConfirm } = useRace();
  const [needRefresh, setNeedRefresh] = useState(false);
  const updateSWRef = useRef(null);
  const pendingCountRef = useRef(0);
  pendingCountRef.current = (pendingSyncQueue?.length || 0) + (deadLetterQueue?.length || 0);

  useEffect(() => {
    let cancelled = false;
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (cancelled) return;
        updateSWRef.current = registerSW({
          immediate: true,
          onNeedRefresh() {
            if (!cancelled) setNeedRefresh(true);
          },
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!needRefresh) return null;

  const applyUpdate = async () => {
    const unsynced = pendingCountRef.current;
    if (unsynced > 0) {
      const confirmed = await showConfirm(
        'มีรายการสแกนที่ยังไม่ได้ซิงค์',
        `ยังมี ${unsynced} รายการที่ยังไม่ได้ส่งขึ้นเซิร์ฟเวอร์ การอัปเดตจะรีโหลดหน้าจอ ต้องการอัปเดตตอนนี้หรือไม่?`
      );
      if (!confirmed) return;
    }
    await updateSWRef.current?.();
  };

  return (
    <button type="button" className="pwa-update-banner" onClick={applyUpdate}>
      มีเวอร์ชันใหม่ แตะเพื่ออัปเดต
    </button>
  );
}
