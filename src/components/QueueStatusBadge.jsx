import { RefreshCw, CheckCircle2, WifiOff, AlertTriangle } from 'lucide-react';
import { useRace } from '../context/RaceContext';

export default function QueueStatusBadge({
  pendingOnlineText,
  pendingOfflineText,
  idleText,
}) {
  const {
    pendingSyncQueue,
    deadLetterQueue,
    isOnline,
    networkMode,
    openSyncQueuePanel,
  } = useRace();

  const pendingCount = pendingSyncQueue?.length || 0;
  const deadCount = deadLetterQueue?.length || 0;

  return (
    <button
      type="button"
      onClick={openSyncQueuePanel}
      title="เปิดคิวซิงค์ข้อมูลสแกน"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        border: 'none',
        background: 'transparent',
        padding: 0,
        cursor: 'pointer',
      }}
    >
      {pendingCount > 0 ? (
        isOnline ? (
          <span className="db-sync-badge syncing" style={{ fontSize: '11px', padding: '3px 8px' }}>
            <RefreshCw size={11} className="spin" />
            {pendingOnlineText(pendingCount)}
          </span>
        ) : (
          <span className="db-sync-badge offline" style={{ fontSize: '11px', padding: '3px 8px' }}>
            <WifiOff size={11} />
            {pendingOfflineText(pendingCount, networkMode)}
          </span>
        )
      ) : deadCount > 0 ? (
        <span className="db-sync-badge err" style={{ fontSize: '11px', padding: '3px 8px' }}>
          <AlertTriangle size={11} />
          ส่งไม่สำเร็จ ({deadCount})
        </span>
      ) : (
        <span className="db-sync-badge synced" style={{ fontSize: '11px', padding: '3px 8px' }}>
          <CheckCircle2 size={11} />
          {idleText(networkMode)}
        </span>
      )}
      {pendingCount > 0 && deadCount > 0 && (
        <span className="db-sync-badge err" style={{ fontSize: '11px', padding: '3px 8px' }}>
          <AlertTriangle size={11} />
          ส่งไม่สำเร็จ ({deadCount})
        </span>
      )}
    </button>
  );
}
