export function restoreDeadLetters(deadLetters, pendingQueue, ids = null) {
  const dead = Array.isArray(deadLetters) ? deadLetters : [];
  const pending = Array.isArray(pendingQueue) ? pendingQueue : [];
  const idSet = ids == null ? null : new Set(ids);
  const pendingIds = new Set(pending.map((item) => item?.id).filter(Boolean));

  const restored = [];
  const remainingDead = [];

  dead.forEach((item) => {
    const selected = idSet == null || idSet.has(item?.id);
    if (!selected) {
      remainingDead.push(item);
      return;
    }
    if (item?.id && pendingIds.has(item.id)) return;
    restored.push({ ...item, attempts: 0 });
    if (item?.id) pendingIds.add(item.id);
  });

  return {
    pending: [...pending, ...restored],
    deadLetters: remainingDead,
  };
}
