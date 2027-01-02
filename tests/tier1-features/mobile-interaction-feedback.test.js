import { describe, expect, it } from 'vitest';
import { getInteractionSpeechLabel } from '../../mobile/src/services/interactionFeedback.js';

function Text() {}

describe('Mobile button speech labels', () => {
  it('prefers an explicit accessible label', () => {
    expect(getInteractionSpeechLabel('Save member', 'Other text', 'Action')).toBe('Save member');
  });

  it('speaks the full member name instead of avatar initials', () => {
    expect(getInteractionSpeechLabel('Ravi Kumar', 'Ra', 'Action')).toBe('Ravi Kumar');
  });

  it('reads the primary text label without announcing icon names or extra card details', () => {
    const children = [
      { type: function Icon() {}, props: { name: 'mic' } },
      {
        type: Text,
        props: { children: ['Apply ', { type: Text, props: { children: 'amount' } }] }
      }
    ];

    expect(getInteractionSpeechLabel('', children, 'Action')).toBe('Apply amount');
  });

  it('uses the localized fallback for icon-only controls', () => {
    expect(getInteractionSpeechLabel('', null, 'Button pressed')).toBe('Button pressed');
  });
});
