import React from 'react';
import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED } from '../theme/palettes';
import { useTheme } from '../theme/ThemeContext';

export const SectionCard: React.FC<{
  title?: string;
  subtitle?: string;
  rightAction?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}> = ({ title, subtitle, rightAction, style, children }) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.sectionCard,
        {
          backgroundColor: colors.surface,
          borderColor: colors.outline,
        },
        style,
      ]}
    >
      {(title || rightAction) && (
        <View style={styles.sectionHeader}>
          <View style={{ flex: 1 }}>
            {title && (
              <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>{title}</Text>
            )}
            {subtitle && (
              <Text style={[styles.sectionSubtitle, { color: colors.onSurfaceVariant }]}>
                {subtitle}
              </Text>
            )}
          </View>
          {rightAction}
        </View>
      )}
      {children}
    </View>
  );
};

export const TelemetryTile: React.FC<{
  label: string;
  value: string;
  sublabel?: string;
  accentColor?: string;
  style?: StyleProp<ViewStyle>;
}> = ({ label, value, sublabel, accentColor, style }) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.telemetryTile,
        {
          backgroundColor: colors.surfaceVariant,
          borderColor: colors.outline,
        },
        style,
      ]}
    >
      <Text style={[styles.tileLabel, { color: colors.onSurfaceVariant }]} numberOfLines={1}>
        {label}
      </Text>
      <Text
        style={[styles.tileValue, { color: accentColor || colors.onSurface }]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      {sublabel ? (
        <Text style={[styles.tileSub, { color: colors.onSurfaceVariant }]} numberOfLines={1}>
          {sublabel}
        </Text>
      ) : null}
    </View>
  );
};

export const SignalBars: React.FC<{ level: number | null; maxBars?: number }> = ({
  level,
  maxBars = 4,
}) => {
  const { colors } = useTheme();
  const safeLevel = level ?? 0;
  const activeColor =
    safeLevel >= 3 ? SIGNAL_GREEN : safeLevel === 2 ? SIGNAL_AMBER : SIGNAL_RED;

  return (
    <View style={styles.signalRow}>
      {Array.from({ length: maxBars }).map((_, idx) => {
        const barNum = idx + 1;
        const active = level != null && barNum <= safeLevel;
        return (
          <View
            key={barNum}
            style={[
              styles.signalBar,
              {
                height: 6 + idx * 4,
                backgroundColor: active ? activeColor : colors.outline,
              },
            ]}
          />
        );
      })}
    </View>
  );
};

export const PillBadge: React.FC<{
  label: string;
  color: string;
  textColor?: string;
}> = ({ label, color, textColor }) => (
  <View style={[styles.badge, { backgroundColor: `${color}22`, borderColor: `${color}66` }]}>
    <Text style={[styles.badgeText, { color: textColor ?? color }]} numberOfLines={1}>
      {label}
    </Text>
  </View>
);

export const ActionButton: React.FC<{
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger';
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}> = ({ label, onPress, variant = 'primary', disabled, icon, style }) => {
  const { colors } = useTheme();

  const bg =
    variant === 'primary'
      ? colors.primary
      : variant === 'secondary'
        ? colors.primaryContainer
        : variant === 'danger'
          ? colors.errorContainer
          : 'transparent';
  const fg =
    variant === 'primary'
      ? colors.onPrimary
      : variant === 'secondary'
        ? colors.onPrimaryContainer
        : variant === 'danger'
          ? colors.onErrorContainer
          : colors.primary;
  const borderColor = variant === 'outline' ? colors.outline : 'transparent';

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.actionBtn,
        {
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === 'outline' ? 1 : 0,
          opacity: disabled ? 0.45 : 1,
        },
        style,
      ]}
    >
      {icon}
      <Text style={[styles.actionBtnText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
};

export const StatusSnackbar: React.FC<{
  message: string | null;
  onDismiss: () => void;
}> = ({ message, onDismiss }) => {
  const { colors } = useTheme();
  if (!message) return null;
  return (
    <View
      style={[
        styles.snackbar,
        {
          backgroundColor: colors.onSurface,
        },
      ]}
    >
      <Text style={[styles.snackbarText, { color: colors.surface }]} numberOfLines={3}>
        {message}
      </Text>
      <TouchableOpacity onPress={onDismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Text style={[styles.snackbarDismiss, { color: colors.primary }]}>Tamam</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  sectionCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  sectionSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  telemetryTile: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    minWidth: 100,
    flex: 1,
  },
  tileLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  tileValue: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 3,
  },
  tileSub: {
    fontSize: 11,
    marginTop: 2,
  },
  signalRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    height: 20,
  },
  signalBar: {
    width: 4,
    borderRadius: 2,
  },
  badge: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 42,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  snackbar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 84,
    zIndex: 50,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  snackbarText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  snackbarDismiss: {
    fontSize: 13,
    fontWeight: '700',
  },
});
