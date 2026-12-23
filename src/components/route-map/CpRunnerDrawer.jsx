import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { formatPassTime, passTimeAt, sortRunnersByBib } from '../../lib/routeProgress';

export default function CpRunnerDrawer({
  station,
  passed,
  inSegment,
  categories,
  onClose,
}) {
  const [tab, setTab] = useState('passed');
  const [search, setSearch] = useState('');

  const colorByCat = useMemo(() => {
    const map = {};
    (categories || []).forEach((cat) => {
      if (cat.name) map[cat.name] = cat.color;
      if (cat.id) map[cat.id] = cat.color;
    });
    return map;
  }, [categories]);

  const rows = useMemo(() => {
    const source = tab === 'passed' ? passed : inSegment;
    const q = search.trim().toLowerCase();
    const filtered = (source || []).filter((runner) => {
      if (!q) return true;
      return String(runner.bib || '').toLowerCase().includes(q)
        || String(runner.name || '').toLowerCase().includes(q);
    });
    return sortRunnersByBib(filtered);
  }, [tab, passed, inSegment, search]);

  if (!station) return null;

  return (
    <aside className="rm-drawer">
      <div className="rm-drawer-head">
        <div>
          <div className="eyebrow">{station.type || 'CP'}</div>
          <h2>{station.name}</h2>
        </div>
        <button type="button" className="btn-icon rm-drawer-close" onClick={onClose} aria-label="ปิดรายชื่อ">
          <X size={18} />
        </button>
      </div>

      <div className="rm-tabs">
        <button type="button" className={tab === 'passed' ? 'active' : ''} onClick={() => setTab('passed')}>
          ผ่านจุดนี้แล้ว ({passed?.length || 0})
        </button>
        <button type="button" className={tab === 'segment' ? 'active' : ''} onClick={() => setTab('segment')}>
          ล่าสุดอยู่ช่วงนี้ ({inSegment?.length || 0})
        </button>
      </div>

      <input
        className="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="ค้นหา BIB หรือชื่อ"
      />

      <div className="rm-drawer-list">
        {rows.length === 0 ? (
          <div className="empty">ไม่พบนักวิ่งในรายการนี้</div>
        ) : rows.map((runner) => {
          const catLabel = runner.cat || '—';
          const color = colorByCat[runner.category_id] || colorByCat[runner.cat] || '#64748b';
          const time = tab === 'passed' ? formatPassTime(passTimeAt(runner, station)) : null;
          return (
            <div key={runner.id || runner.bib} className="rm-runner-row">
              <div>
                <div className="mono rm-bib">{runner.bib}</div>
                <div className="rm-name">{runner.name || '—'}</div>
              </div>
              <div className="rm-runner-meta">
                <span className="badge" style={{ borderColor: color, color }}>{catLabel}</span>
                {time && <span className="mono">{time}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
