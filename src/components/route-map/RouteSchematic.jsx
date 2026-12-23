import { formatCutoff } from '../../lib/routeProgress';

function typeLabel(type) {
  if (type === 'START') return 'START';
  if (type === 'FINISH') return 'FINISH';
  return 'CP';
}

export default function RouteSchematic({
  route,
  progress,
  routeColor,
  distanceLabel,
  onSelectStation,
}) {
  if (!route?.length) {
    return <div className="empty">ยังไม่มีจุดตรวจของระยะนี้</div>;
  }

  return (
    <div className="rm-schematic">
      {distanceLabel && <div className="rm-schematic-meta">{distanceLabel}</div>}
      <div className="rm-flow">
        {progress.nodes.map((node, index) => {
          const cutoff = formatCutoff(node.station.cutoff_time);
          const segment = progress.segments[index];
          return (
            <div key={node.station.id} className="rm-flow-item">
              <button
                type="button"
                className="rm-node"
                style={{ borderColor: routeColor || 'var(--line)' }}
                onClick={() => onSelectStation(node.station)}
              >
                <span className="eyebrow">{typeLabel(node.station.type)}</span>
                <strong>{node.station.name}</strong>
                <span className="rm-node-pass">{node.passed.length} ผ่านแล้ว</span>
                <span className="rm-node-remain">ยังไม่ถึง {node.remaining.length}</span>
                {cutoff && <span className="rm-node-cut">Cutoff {cutoff}</span>}
              </button>
              {segment && (
                <div className="rm-segment" title={`${segment.from.name} → ${segment.to.name}`}>
                  <span className="rm-segment-line" style={{ background: routeColor || 'var(--ink)' }} />
                  <span className="rm-segment-count">{segment.runners.length} คนในช่วงนี้</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
