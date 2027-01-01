import { describe, expect, it } from 'vitest';
import { applyAmountToPresentMembers } from '../../mobile/src/services/meetingAmounts.js';

describe('mobile meeting bulk savings amount', () => {
  it('applies the entered amount to present members without changing absent members', () => {
    const current = { 1: '50', 2: '75', 3: '25' };
    const members = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const attendance = { 1: 'present', 2: 'absent', 3: 'present' };

    expect(applyAmountToPresentMembers('100', members, attendance, current)).toEqual({
      1: '100',
      2: '75',
      3: '100'
    });
    expect(current).toEqual({ 1: '50', 2: '75', 3: '25' });
  });
});
