import React, { useCallback } from 'react';
import {
  Platform,
  TouchableOpacity as NativeTouchableOpacity,
  Vibration
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { speakHindi } from '../services/permissions';
import { getInteractionSpeechLabel } from '../services/interactionFeedback';

async function triggerTapHaptic() {
  try {
    if (Platform.OS === 'android') {
      Vibration.vibrate(12);
      return;
    }
    if (Platform.OS === 'ios') {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch {
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      // Haptic feedback is unavailable on some devices and platforms.
    }
  }
}

const InteractiveTouchable = React.forwardRef(({
  accessibilityLabel,
  children,
  disabled,
  onPress,
  suppressSpeechFeedback = false,
  ...props
}, ref) => {
  const { i18n, t } = useTranslation();
  const handlePress = useCallback((event) => {
    if (disabled) return;
    void triggerTapHaptic();
    const result = onPress?.(event);
    if (!suppressSpeechFeedback) {
      const label = getInteractionSpeechLabel(
        accessibilityLabel,
        children,
        t('common.button_feedback', { defaultValue: 'Button pressed' })
      );
      void speakHindi(label, { lang: i18n.language });
    }
    return result;
  }, [accessibilityLabel, children, disabled, i18n.language, onPress, suppressSpeechFeedback, t]);

  return React.createElement(
    NativeTouchableOpacity,
    {
      ref,
      ...props,
      accessibilityRole: props.accessibilityRole || 'button',
      accessibilityLabel,
      disabled,
      onPress: handlePress
    },
    children
  );
});

InteractiveTouchable.displayName = 'InteractiveTouchable';

export default InteractiveTouchable;
