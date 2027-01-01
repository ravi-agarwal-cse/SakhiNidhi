export function applyAmountToPresentMembers(amount, members, attendance, currentAmounts) {
  const normalizedAmount = String(amount ?? '').replace(/\D/g, '');
  const next = { ...currentAmounts };

  if (!normalizedAmount) return next;

  for (const member of members) {
    if (attendance[member.id] === 'present') next[member.id] = normalizedAmount;
  }

  return next;
}
