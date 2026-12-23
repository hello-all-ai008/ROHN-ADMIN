import { RefreshCw, X, AlertTriangle, CloudUpload } from 'lucide-react';
import { useRace } from '../context/RaceContext';

const TYPE_LABEL = {
  CHECKIN: 'เช็คอิน',
  CP: 'จุดตรวจ',
  FINISH: 'เส้นชัย',
};

function formatScanTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return isNaN(d.getTime()) ? '—' : d.toLocaleTimeString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function QueueRow({ item, actionLabel, onAction, actionDisabled }) {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '8px',
      padding: '8px 0',
      borderBottom: '1px solid var(--line)',
    }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: '13px' }}>BIB {item.bib || '—'}</div>
        <div style={{ fontSize: '11.5px', color: 'var(--ink-2)' }}>
          {TYPE_LABEL[item.type] || item.type || 'สแกน'} · {formatScanTime(item.time)}
          {item.attempts ? ` · ลองแล้ว ${item.attempts} ครั้ง` : ''}
        </div>
      </div>
      {onAction && (
        <button
          type="button"
          onClick={onAction}
          disabled={actionDisabled}
          className="btn"
          style={{
            padding: '5px 10px',
            fontSize: '12px',
            fontWeight: 700,
            borderRadius: '8px',
            border: '1px solid #bfdbfe',
            background: '#eff6ff',
            color: '#1d4ed8',
            cursor: actionDisabled ? 'not-allowed' : 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export default function SyncQueuePanel() {
  const {
    syncQueueOpen,
    closeSyncQueuePanel,
    pendingSyncQueue,
    deadLetterQueue,
    retryDeadLetterItem,
    retryAllDeadLetters,
    syncPendingQueue,
    isOnline,
    isSyncingQueue,
  } = useRace();

  if (!syncQueueOpen) return null;

  const pending = pendingSyncQueue || [];
  const dead = deadLetterQueue || [];

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0,0,0,0.5)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9998,
      padding: '16px',
    }}>
      <div className="card" style={{
        background: 'var(--bg)',
        width: '440px',
        maxWidth: '100%',
        maxHeight: '80vh',
        overflow: 'auto',
        padding: '18px',
        borderRadius: '12px',
        boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
          <h3 style={{ margin: 0, fontSize: '16px' }}>คิวซิงค์ข้อมูลสแกน</h3>
          <button
            type="button"
            onClick={closeSyncQueuePanel}
            style={{ border: 'none', background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer' }}
            title="ปิด"
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <button
            type="button"
            onClick={syncPendingQueue}
            disabled={!isOnline || pending.length === 0 || isSyncingQueue}
            className="btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 10px',
              fontSize: '12px',
              fontWeight: 700,
              borderRadius: '8px',
              border: '1px solid #fde68a',
              background: '#fef3c7',
              color: '#92400e',
              cursor: !isOnline || pending.length === 0 || isSyncingQueue ? 'not-allowed' : 'pointer',
            }}
          >
            {isSyncingQueue ? <RefreshCw size={13} className="spin" /> : <CloudUpload size={13} />}
            ส่งคิวค้างอยู่
          </button>
          {dead.length > 0 && (
            <button
              type="button"
              onClick={retryAllDeadLetters}
              className="btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 10px',
                fontSize: '12px',
                fontWeight: 700,
                borderRadius: '8px',
                border: '1px solid #fecaca',
                background: '#fef2f2',
                color: '#b91c1c',
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={13} />
              ลองส่งรายการที่ล้มเหลวทั้งหมด
            </button>
          )}
        </div>

        <div style={{ fontSize: '12.5px', fontWeight: 700, marginBottom: '4px' }}>
          รอส่ง ({pending.length})
        </div>
        {pending.length === 0 ? (
          <div style={{ fontSize: '12px', color: 'var(--ink-2)', padding: '8px 0 12px' }}>ไม่มีรายการค้างส่ง</div>
        ) : (
          pending.map((item) => <QueueRow key={item.id} item={item} />)
        )}

        <div style={{ fontSize: '12.5px', fontWeight: 700, margin: '12px 0 4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <AlertTriangle size={14} color="#b91c1c" />
          ส่งไม่สำเร็จ ({dead.length})
        </div>
        {dead.length === 0 ? (
          <div style={{ fontSize: '12px', color: 'var(--ink-2)', padding: '8px 0' }}>ไม่มีรายการที่ส่งไม่สำเร็จ</div>
        ) : (
          dead.map((item) => (
            <QueueRow
              key={item.id}
              item={item}
              actionLabel="ลองใหม่"
              onAction={() => retryDeadLetterItem(item.id)}
            />
          ))
        )}
      </div>
    </div>
  );
}
