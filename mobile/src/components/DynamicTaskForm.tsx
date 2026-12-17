import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useResponsive } from '../hooks/useResponsive';
import { useTheme } from '../theme/ThemeContext';
import { DropdownItem, TaskDefinition, TaskField } from '../types/field';
import { PillBadge } from './CommonUI';

interface DynamicTaskFormProps {
  task: TaskDefinition;
  dynamicValues: Record<string, string>;
  selectedChain: DropdownItem[];
  childrenForParent: (parentId: number | null) => DropdownItem[];
  onChangeValue: (fieldCode: string, value: string) => void;
  onSelectCascading: (levelIndex: number, item: DropdownItem) => void;
  onClearCascadingFromLevel: (levelIndex: number) => void;
  onInputFocus?: (target: any) => void;
}

function parseOptions(optionsJson?: string | null): string[] {
  if (!optionsJson) return [];
  try {
    const parsed = JSON.parse(optionsJson);
    if (Array.isArray(parsed)) {
      return parsed.map((x) => (typeof x === 'string' ? x : String(x?.label ?? x?.name ?? x)));
    }
  } catch {
    // ignore
  }
  return [];
}

export function isFieldVisible(
  field: TaskField,
  allFields: TaskField[],
  dynamicValues: Record<string, string>,
  selectedChain: DropdownItem[],
): boolean {
  if (!field.parentFieldId) return true;
  const parent = allFields.find((f) => f.id === field.parentFieldId);
  if (!parent) return true;

  let parentVal = '';
  if (parent.fieldType === 'CASCADING_DROPDOWN') {
    // Match against any selected item name or code in the cascading chain
    if (!field.visibleWhenValue) return selectedChain.length > 0;
    const targets = field.visibleWhenValue
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return selectedChain.some(
      (item) =>
        targets.includes(item.name.toLowerCase()) ||
        targets.includes(item.code.toLowerCase()) ||
        targets.includes(String(item.id)),
    );
  } else {
    parentVal = (dynamicValues[parent.code] ?? parent.defaultValue ?? '').trim();
    if (!field.visibleWhenValue) return parentVal.length > 0;
    const targets = field.visibleWhenValue
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return targets.includes(parentVal.toLowerCase());
  }
}

export const DynamicTaskForm: React.FC<DynamicTaskFormProps> = ({
  task,
  dynamicValues,
  selectedChain,
  childrenForParent,
  onChangeValue,
  onSelectCascading,
  onClearCascadingFromLevel,
  onInputFocus,
}) => {
  const { colors } = useTheme();
  const { isWideLayout } = useResponsive();

  const [cascadingPicker, setCascadingPicker] = useState<{
    levelIndex: number;
    title: string;
    items: DropdownItem[];
  } | null>(null);

  const [simplePicker, setSimplePicker] = useState<{
    fieldCode: string;
    title: string;
    options: string[];
  } | null>(null);

  const visibleFields = useMemo(
    () =>
      [...task.fields]
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
        .filter((f) => isFieldVisible(f, task.fields, dynamicValues, selectedChain)),
    [task.fields, dynamicValues, selectedChain],
  );

  const renderCascadingField = (field: TaskField) => {
    const levels: {
      levelIndex: number;
      label: string;
      selected: DropdownItem | null;
      options: DropdownItem[];
    }[] = [];

    const labelFor = (idx: number) => {
      if (idx === 0) return `${field.label} — 1. Seviye${field.isRequired ? ' *' : ''}`;
      if (idx === 1) return '2. Seviye — Kategori / Arıza';
      if (idx === 2) return '3. Seviye — Alt Detay';
      return `${idx + 1}. Seviye`;
    };

    const rootOpts = childrenForParent(field.dropdownRootId ?? null);
    if (rootOpts.length > 0) {
      levels.push({
        levelIndex: 0,
        label: labelFor(0),
        selected: selectedChain[0] ?? null,
        options: rootOpts,
      });
    }
    for (let i = 0; i < selectedChain.length; i++) {
      const nextOpts = childrenForParent(selectedChain[i].id);
      if (nextOpts.length > 0) {
        levels.push({
          levelIndex: i + 1,
          label: labelFor(i + 1),
          selected: selectedChain[i + 1] ?? null,
          options: nextOpts,
        });
      }
    }

    return (
      <View key={field.id} style={styles.fieldBlock}>
        {levels.map((lvl) => (
          <View key={lvl.levelIndex} style={styles.dropdownRow}>
            <TouchableOpacity
              activeOpacity={0.75}
              style={[
                styles.dropdownTrigger,
                {
                  backgroundColor: colors.surfaceVariant,
                  borderColor: lvl.selected ? colors.primary : colors.outline,
                },
              ]}
              onPress={() =>
                setCascadingPicker({
                  levelIndex: lvl.levelIndex,
                  title: lvl.label,
                  items: lvl.options,
                })
              }
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>
                  {lvl.label}
                </Text>
                <Text
                  style={[
                    styles.dropdownVal,
                    { color: lvl.selected ? colors.onSurface : colors.onSurfaceVariant },
                  ]}
                  numberOfLines={1}
                >
                  {lvl.selected ? lvl.selected.name : 'Seçiniz...'}
                </Text>
              </View>
              <MaterialIcons name="arrow-drop-down" size={24} color={colors.onSurfaceVariant} />
            </TouchableOpacity>
            {lvl.selected ? (
              <TouchableOpacity
                style={[
                  styles.clearBtn,
                  { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
                ]}
                onPress={() => onClearCascadingFromLevel(lvl.levelIndex)}
              >
                <MaterialIcons name="close" size={18} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            ) : null}
          </View>
        ))}
      </View>
    );
  };

  const renderField = (field: TaskField) => {
    if (field.fieldType === 'CASCADING_DROPDOWN') {
      return renderCascadingField(field);
    }

    const val = dynamicValues[field.code] ?? field.defaultValue ?? '';
    const title = `${field.label}${field.isRequired ? ' *' : ''}${
      field.unitLabel ? ` (${field.unitLabel})` : ''
    }`;

    if (field.fieldType === 'RADIO') {
      const options = parseOptions(field.optionsJson);
      return (
        <View key={field.id} style={styles.fieldBlock}>
          <Text style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>{title}</Text>
          <View style={styles.radioWrap}>
            {options.map((opt) => {
              const selected = val === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  activeOpacity={0.75}
                  onPress={() => onChangeValue(field.code, opt)}
                  style={[
                    styles.radioChip,
                    {
                      backgroundColor: selected ? colors.primaryContainer : colors.surfaceVariant,
                      borderColor: selected ? colors.primary : colors.outline,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.radioOuter,
                      { borderColor: selected ? colors.primary : colors.onSurfaceVariant },
                    ]}
                  >
                    {selected ? (
                      <View style={[styles.radioInner, { backgroundColor: colors.primary }]} />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.radioLabel,
                      { color: selected ? colors.onPrimaryContainer : colors.onSurface },
                    ]}
                  >
                    {opt}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      );
    }

    if (field.fieldType === 'DROPDOWN') {
      const options = parseOptions(field.optionsJson);
      return (
        <View key={field.id} style={styles.fieldBlock}>
          <View style={styles.dropdownRow}>
            <TouchableOpacity
              activeOpacity={0.75}
              style={[
                styles.dropdownTrigger,
                {
                  backgroundColor: colors.surfaceVariant,
                  borderColor: val ? colors.primary : colors.outline,
                },
              ]}
              onPress={() =>
                setSimplePicker({
                  fieldCode: field.code,
                  title,
                  options,
                })
              }
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>{title}</Text>
                <Text
                  style={[
                    styles.dropdownVal,
                    { color: val ? colors.onSurface : colors.onSurfaceVariant },
                  ]}
                  numberOfLines={1}
                >
                  {val || 'Seçiniz...'}
                </Text>
              </View>
              <MaterialIcons name="arrow-drop-down" size={24} color={colors.onSurfaceVariant} />
            </TouchableOpacity>
            {val ? (
              <TouchableOpacity
                style={[
                  styles.clearBtn,
                  { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
                ]}
                onPress={() => onChangeValue(field.code, '')}
              >
                <MaterialIcons name="close" size={18} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      );
    }

    if (field.fieldType === 'CHECKBOX') {
      const checked = val === 'true' || val === '1' || val === 'Evet';
      return (
        <View
          key={field.id}
          style={[
            styles.switchRow,
            { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
          ]}
        >
          <Text style={[styles.switchLabel, { color: colors.onSurface }]}>{title}</Text>
          <Switch
            value={checked}
            onValueChange={(v) => onChangeValue(field.code, v ? 'true' : 'false')}
          />
        </View>
      );
    }

    if (field.fieldType === 'DATE') {
      const todayIso = new Date().toISOString().slice(0, 10);
      return (
        <View key={field.id} style={styles.fieldBlock}>
          <Text style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>{title}</Text>
          <View style={styles.dateRow}>
            <TextInput
              value={val}
              onChangeText={(txt) => onChangeValue(field.code, txt)}
              onFocus={(e) => onInputFocus?.(e.target)}
              placeholder={field.placeholder || 'YYYY-AA-GG'}
              placeholderTextColor={colors.onSurfaceVariant}
              style={[
                styles.input,
                {
                  flex: 1,
                  backgroundColor: colors.surfaceVariant,
                  borderColor: colors.outline,
                  color: colors.onSurface,
                },
              ]}
            />
            <TouchableOpacity
              style={[styles.todayBtn, { backgroundColor: colors.primaryContainer }]}
              onPress={() => onChangeValue(field.code, todayIso)}
            >
              <MaterialIcons name="today" size={16} color={colors.onPrimaryContainer} />
              <Text style={[styles.todayBtnText, { color: colors.onPrimaryContainer }]}>Bugün</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (field.fieldType === 'NUMBER') {
      return (
        <View key={field.id} style={styles.fieldBlock}>
          <Text style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>{title}</Text>
          <TextInput
            value={val}
            onChangeText={(txt) => onChangeValue(field.code, txt.replace(/[^0-9.,-]/g, ''))}
            onFocus={(e) => onInputFocus?.(e.target)}
            placeholder={field.placeholder || '0'}
            placeholderTextColor={colors.onSurfaceVariant}
            keyboardType="decimal-pad"
            style={[
              styles.input,
              {
                backgroundColor: colors.surfaceVariant,
                borderColor: colors.outline,
                color: colors.onSurface,
              },
            ]}
          />
        </View>
      );
    }

    if (field.fieldType === 'TEXTAREA') {
      return (
        <View key={field.id} style={styles.fieldBlock}>
          <Text style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>{title}</Text>
          <TextInput
            value={val}
            onChangeText={(txt) => onChangeValue(field.code, txt)}
            onFocus={(e) => onInputFocus?.(e.target)}
            placeholder={field.placeholder || ''}
            placeholderTextColor={colors.onSurfaceVariant}
            multiline
            numberOfLines={3}
            style={[
              styles.textArea,
              {
                backgroundColor: colors.surfaceVariant,
                borderColor: colors.outline,
                color: colors.onSurface,
              },
            ]}
          />
        </View>
      );
    }

    // Default: TEXT
    return (
      <View key={field.id} style={styles.fieldBlock}>
        <Text style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>{title}</Text>
        <TextInput
          value={val}
          onChangeText={(txt) => onChangeValue(field.code, txt)}
          onFocus={(e) => onInputFocus?.(e.target)}
          placeholder={field.placeholder || ''}
          placeholderTextColor={colors.onSurfaceVariant}
          style={[
            styles.input,
            {
              backgroundColor: colors.surfaceVariant,
              borderColor: colors.outline,
              color: colors.onSurface,
            },
          ]}
        />
      </View>
    );
  };

  return (
    <View style={styles.root}>
      {visibleFields.map(renderField)}

      {/* Cascading Dropdown Modal */}
      <Modal
        visible={cascadingPicker != null}
        transparent
        animationType="fade"
        onRequestClose={() => setCascadingPicker(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.modalBackdrop}
          onPress={() => setCascadingPicker(null)}
        >
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.outline,
                maxWidth: isWideLayout ? 520 : '100%',
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
                {cascadingPicker?.title}
              </Text>
              <TouchableOpacity onPress={() => setCascadingPicker(null)}>
                <MaterialIcons name="close" size={22} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={cascadingPicker?.items ?? []}
              keyExtractor={(item) => String(item.id)}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.optionItem, { borderBottomColor: colors.outline }]}
                  onPress={() => {
                    if (cascadingPicker) {
                      onSelectCascading(cascadingPicker.levelIndex, item);
                    }
                    setCascadingPicker(null);
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optionName, { color: colors.onSurface }]}>
                      {item.name}
                    </Text>
                    {item.description ? (
                      <Text style={[styles.optionDesc, { color: colors.onSurfaceVariant }]}>
                        {item.description}
                      </Text>
                    ) : null}
                  </View>
                  {item.defaultUnitCost != null ? (
                    <PillBadge
                      label={`${item.defaultUnitCost.toFixed(0)} ${item.currencyCode}`}
                      color={colors.primary}
                    />
                  ) : null}
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Simple Dropdown Modal */}
      <Modal
        visible={simplePicker != null}
        transparent
        animationType="fade"
        onRequestClose={() => setSimplePicker(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.modalBackdrop}
          onPress={() => setSimplePicker(null)}
        >
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.outline,
                maxWidth: isWideLayout ? 480 : '100%',
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
                {simplePicker?.title}
              </Text>
              <TouchableOpacity onPress={() => setSimplePicker(null)}>
                <MaterialIcons name="close" size={22} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={simplePicker?.options ?? []}
              keyExtractor={(opt) => opt}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.optionItem, { borderBottomColor: colors.outline }]}
                  onPress={() => {
                    if (simplePicker) {
                      onChangeValue(simplePicker.fieldCode, item);
                    }
                    setSimplePicker(null);
                  }}
                >
                  <Text style={[styles.optionName, { color: colors.onSurface }]}>{item}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { gap: 10 },
  fieldBlock: { gap: 6 },
  fieldLabel: { fontSize: 11, fontWeight: '600' },
  dropdownRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dropdownTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dropdownVal: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  clearBtn: {
    width: 42,
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  radioChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  radioOuter: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: { width: 8, height: 8, borderRadius: 4 },
  radioLabel: { fontSize: 13, fontWeight: '600' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  switchLabel: { flex: 1, fontSize: 13, fontWeight: '600' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  todayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    height: 42,
    borderRadius: 10,
  },
  todayBtnText: { fontSize: 12, fontWeight: '700' },
  input: {
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  textArea: {
    minHeight: 74,
    borderRadius: 11,
    borderWidth: 1,
    padding: 10,
    textAlignVertical: 'top',
    fontSize: 14,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalSheet: {
    width: '100%',
    maxHeight: '75%',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
  },
  modalTitle: { fontSize: 16, fontWeight: '700' },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  optionName: { fontSize: 14, fontWeight: '600' },
  optionDesc: { fontSize: 12, marginTop: 2 },
});
