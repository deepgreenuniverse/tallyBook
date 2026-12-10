import { useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { Screen } from '@/components/Screen';
import { useTheme } from '@/contexts/ThemeContext';
import { StorageService, RenovationRecord, RENOVATION_CATEGORIES, getCategoryInfo, isRefund, signedAmount, sumSigned, REFUND_SUBCATEGORY } from '@/utils/renovation';

// 金额输入统一格式化：只留数字和一个小数点，限制整数 7 位、小数 2 位
const formatMoneyInput = (value: string) => {
  const cleaned = value.replace(/[^\d.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length > 2) return parts[0] + '.' + parts.slice(1).join('');
  if (parts[1] && parts[1].length > 2) parts[1] = parts[1].slice(0, 2);
  if (parts[0].length > 7) parts[0] = parts[0].slice(0, 7);
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.length > 1 ? intPart + '.' + parts[1] : intPart;
};

export default function StatsPage() {
  const { colors, theme, toggleTheme } = useTheme();
  const insets = useSafeAreaInsets();
  const [records, setRecords] = useState<RenovationRecord[]>([]);
  const [budget, setBudget] = useState(0);
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [monthFilter, setMonthFilter] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RenovationRecord | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editNote, setEditNote] = useState('');
  // 冲账弹窗
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [refundCategory, setRefundCategory] = useState('');

  // 月份列表（从记录中提取）
  const months = [...new Set(records.map((r) => r.date.slice(0, 7)))].sort().reverse();

  // 按月份筛选
  const filteredRecords = monthFilter
    ? records.filter((r) => r.date.startsWith(monthFilter))
    : records;

  // 统计数据（基于筛选后）：退款冲账按负数计入
  const total = sumSigned(filteredRecords);
  const refundedTotal = filteredRecords
    .filter((r) => isRefund(r))
    .reduce((sum: number, r: RenovationRecord) => sum + r.amount, 0);
  const refundCount = filteredRecords.filter((r) => isRefund(r)).length;
  const remaining = budget > 0 ? budget - total : 0;
  const percent = budget > 0 ? Math.max(0, Math.min((total / budget) * 100, 100)) : 0;

  // 按类别统计（退款冲减所属类别）
  const categoryStats = RENOVATION_CATEGORIES.map((cat) => ({
    ...cat,
    total: sumSigned(filteredRecords.filter((r) => r.category === cat.id)),
  })).filter((c) => Math.abs(c.total) > 0.004).sort((a, b) => b.total - a.total);

  // 加载数据
  const loadData = useCallback(async () => {
    const [data, savedBudget] = await Promise.all([
      StorageService.getRecords(),
      StorageService.getBudget(),
    ]);
    setRecords(data);
    setBudget(savedBudget);
  }, []);

  // Tab 切换时刷新数据
  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  // 预算输入格式化
  const handleBudgetInputChange = (value: string) => {
    const cleaned = value.replace(/[^\d.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) return;
    if (parts[0].length > 7) return;
    if (parts[1] && parts[1].length > 2) parts[1] = parts[1].slice(0, 2);
    const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    setBudgetInput(parts.length > 1 ? intPart + '.' + parts[1] : intPart);
  };

  // 打开冲账弹窗
  const openRefundModal = () => {
    setRefundAmount('');
    setRefundNote('');
    setRefundCategory('');
    setShowRefundModal(true);
  };

  // 记一笔冲账：金额存正数，类型标记为 refund，统计时减掉
  // 冲账不选类别时留空，避免把退款算进「其他」分类拉低占比
  const handleRefundConfirm = async () => {
    const num = parseFloat(refundAmount.replace(/,/g, ''));
    if (!num || num <= 0) {
      Alert.alert('提示', '请输入退款金额');
      return;
    }
    await StorageService.addRecord({
      amount: num,
      category: refundCategory || '',
      subCategory: REFUND_SUBCATEGORY,
      room: '',
      note: refundNote.slice(0, 20),
      date: new Date().toISOString(),
      type: 'refund',
    });
    const data = await StorageService.getRecords();
    setRecords(data);
    setShowRefundModal(false);
    Toast.show({ type: 'success', text1: `已冲减 ¥${formatAmount(num)}` });
  };

  // 设置预算
  const handleSetBudget = async () => {
    const num = parseFloat(budgetInput.replace(/,/g, ''));
    if (!num || num <= 0) {
      Alert.alert('提示', '请输入有效金额');
      return;
    }
    if (num > 9999999) {
      Alert.alert('提示', '预算不能超过 1000 万');
      return;
    }
    await StorageService.setBudget(num);
    setBudget(num);
    setShowBudgetModal(false);
    setBudgetInput('');
  };

  // 删除记录
  const handleDeletePress = (id: string) => {
    setDeleteTargetId(id);
    setShowDeleteModal(true);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTargetId) return;
    await StorageService.deleteRecord(deleteTargetId);
    const data = await StorageService.getRecords();
    setRecords(data);
    setShowDeleteModal(false);
    setDeleteTargetId(null);
  };

  // 编辑记录 - 点记录触发
  const handleRecordPress = (record: RenovationRecord) => {
    setEditingRecord(record);
    setEditAmount(record.amount.toString());
    setEditNote(record.note || '');
    setShowEditModal(true);
  };

  // 确认编辑
  const handleEditConfirm = async () => {
    if (!editingRecord) return;
    const num = parseFloat(editAmount);
    if (!num || num <= 0) {
      Alert.alert('提示', '请输入有效金额');
      return;
    }
    await StorageService.updateRecord(editingRecord.id, {
      amount: num,
      note: editNote.slice(0, 20),
    });
    const data = await StorageService.getRecords();
    setRecords(data);
    setShowEditModal(false);
    setEditingRecord(null);
  };

  // 分享（复制到剪贴板）
  const handleShare = async () => {
    const lines: string[] = [];
    lines.push('\u{1F4CA} 装修账单');
    if (monthFilter) {
      const [y, m] = monthFilter.split('-');
      lines.push(`${y}年${parseInt(m)}月`);
    }
    lines.push(`累计支出：${moneyText(total)}（${filteredRecords.length} 笔）`);
    if (refundCount > 0) {
      lines.push(`已退冲账：-¥${formatAmount(refundedTotal)}（${refundCount} 笔）`);
    }
    if (budget > 0) {
      const r = budget - total;
      lines.push(`预算：¥${formatAmount(budget)}  ${r >= 0 ? '剩余 ¥' + formatAmount(r) : '超支 ¥' + formatAmount(Math.abs(r))}`);
    }
    if (categoryStats.length > 0) {
      lines.push('');
      lines.push('分类支出：');
      categoryStats.forEach((c) => {
        lines.push(`  ${c.name}  ¥${formatAmount(c.total)}`);
      });
    }
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      Toast.show({ type: 'success', text1: '已复制到剪贴板，可粘贴分享' });
    } catch {
      Toast.show({ type: 'error', text1: '复制失败，请长按手动复制' });
    }
  };

  const formatAmount = (num: number) => num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // 负数把减号放到货币符号前面，¥-200 看着别扭
  const moneyText = (num: number) => `${num < 0 ? '-' : ''}¥${formatAmount(Math.abs(num))}`;
  const formatDate = (str: string) => {
    const d = new Date(str);
    const month = (d.getMonth() + 1).toString().padStart(2, '0');
    const day = d.getDate().toString().padStart(2, '0');
    const hour = d.getHours().toString().padStart(2, '0');
    const min = d.getMinutes().toString().padStart(2, '0');
    return `${month}/${day} ${hour}:${min}`;
  };

  // 月份显示名称
  const monthLabel = (m: string) => {
    const [y, mn] = m.split('-');
    return `${y}年${parseInt(mn)}月`;
  };

  return (
    <Screen style={{ backgroundColor: colors.background }}>
      <LinearGradient
        colors={theme === 'dark' ? ['#080B1A', '#141B40', '#0C1035'] : ['#F4F6FB', '#FAFBFF', '#EEF2FF']}
        style={StyleSheet.absoluteFill}
      />

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.flex} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 60 }]} showsVerticalScrollIndicator={false}>
          {/* 标题 */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>统计</Text>
            <View style={styles.headerBtns}>
              <TouchableOpacity style={[styles.themeBtn, { backgroundColor: colors.cardBg }]} onPress={handleShare}>
                <Ionicons name="share-outline" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.themeBtn, { backgroundColor: colors.cardBg }]} onPress={toggleTheme}>
                <Ionicons name={theme === 'dark' ? 'sunny' : 'moon'} size={20} color={colors.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.budgetBtn, { backgroundColor: colors.cardBg }]} onPress={() => {
                setBudgetInput(budget > 0 ? budget.toString() : '');
                setShowBudgetModal(true);
              }}>
                <Ionicons name="settings-outline" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          {/* 月份筛选 */}
          {months.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.monthBar} contentContainerStyle={styles.monthBarInner}>
              <TouchableOpacity
                style={[styles.monthChip, monthFilter === '' ? [styles.monthChipActive, { backgroundColor: colors.primary }] : { backgroundColor: colors.cardBg }]}
                onPress={() => setMonthFilter('')}
              >
                <Text style={[styles.monthChipText, { color: monthFilter === '' ? '#FFF' : colors.textSecondary }]}>全部</Text>
              </TouchableOpacity>
              {months.map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.monthChip, monthFilter === m ? [styles.monthChipActive, { backgroundColor: colors.primary }] : { backgroundColor: colors.cardBg }]}
                  onPress={() => setMonthFilter(monthFilter === m ? '' : m)}
                >
                  <Text style={[styles.monthChipText, { color: monthFilter === m ? '#FFF' : colors.textSecondary }]}>{monthLabel(m)}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {/* 总支出 */}
          <View style={styles.totalCard}>
            {theme === 'dark' ? (
              <LinearGradient colors={['rgba(0,229,255,0.12)', 'rgba(0,184,212,0.04)']} style={styles.totalBlur}>
                <Text style={[styles.totalLabel, { color: '#00E5FF' }]}>
                  {monthFilter ? `${monthLabel(monthFilter)} 支出` : '累计支出'}
                </Text>
                <Text style={[styles.totalValue, { color: '#00E5FF' }]}>{moneyText(total)}</Text>
                <Text style={[styles.totalCount, { color: 'rgba(0,229,255,0.5)' }]}>{filteredRecords.length} 笔</Text>
                {refundCount > 0 && (
                  <View style={styles.refundBadge}>
                    <Ionicons name="arrow-undo-outline" size={12} color={colors.success} />
                    <Text style={[styles.refundBadgeText, { color: colors.success }]}>
                      已冲减 ¥{formatAmount(refundedTotal)} · {refundCount} 笔
                    </Text>
                  </View>
                )}
              </LinearGradient>
            ) : (
              <BlurView intensity={15} tint="light" style={[styles.totalBlur, { backgroundColor: colors.cardBg }]}>
                <Text style={[styles.totalLabel, { color: colors.textSecondary }]}>
                  {monthFilter ? `${monthLabel(monthFilter)} 支出` : '累计支出'}
                </Text>
                <Text style={[styles.totalValue, { color: colors.danger }]}>{moneyText(total)}</Text>
                <Text style={[styles.totalCount, { color: colors.textMuted }]}>{filteredRecords.length} 笔</Text>
                {refundCount > 0 && (
                  <View style={styles.refundBadge}>
                    <Ionicons name="arrow-undo-outline" size={12} color={colors.success} />
                    <Text style={[styles.refundBadgeText, { color: colors.success }]}>
                      已冲减 ¥{formatAmount(refundedTotal)} · {refundCount} 笔
                    </Text>
                  </View>
                )}
              </BlurView>
            )}
          </View>

          {/* 预算进度 */}
          {budget > 0 && (
            <View style={styles.budgetCard}>
              <BlurView intensity={theme === 'dark' ? 20 : 10} tint={theme} style={[styles.budgetBlur, { backgroundColor: colors.cardBg, borderWidth: 1, borderColor: colors.cardBorder }]}>
                <View style={styles.budgetHeader}>
                  <Text style={[styles.budgetLabel, { color: colors.textMuted }]}>预算</Text>
                  <Text style={[styles.budgetAmount, { color: colors.text }]}>¥{formatAmount(budget)}</Text>
                </View>
                <View style={[styles.progressBg, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }]}>
                  <View style={[styles.progressFill, {
                    width: `${percent}%`,
                    backgroundColor: percent > 90 ? colors.danger : percent > 70 ? colors.warning : colors.success,
                  }]} />
                </View>
                <View style={styles.budgetFooter}>
                  <Text style={[styles.remainingText, { color: remaining >= 0 ? colors.success : colors.danger }]}>
                    {remaining >= 0 ? `剩余 ¥${formatAmount(remaining)}` : `超支 ¥${formatAmount(Math.abs(remaining))}`}
                  </Text>
                  <Text style={[styles.percentText, { color: colors.textMuted }]}>{percent.toFixed(0)}%</Text>
                </View>
              </BlurView>
            </View>
          )}

          {/* 分类汇总 */}
          {categoryStats.length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>分类支出</Text>
              <View style={styles.categoryList}>
                {categoryStats.map((cat) => (
                  <View key={cat.id} style={[styles.categoryItem, { backgroundColor: colors.cardBg }]}>
                    <View style={[styles.catDot, { backgroundColor: cat.color }]} />
                    <Text style={[styles.catName, { color: colors.textSecondary }]}>{cat.name}</Text>
                    <Text style={[styles.catAmount, { color: cat.total < 0 ? colors.success : colors.text }]}>{moneyText(cat.total)}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* 支出明细 */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>记录明细</Text>
            {filteredRecords.length === 0 ? (
              <View style={styles.emptyCard}>
                <BlurView intensity={theme === 'dark' ? 20 : 10} tint={theme} style={[styles.emptyBlur, { backgroundColor: colors.cardBg }]}>
                  <Ionicons name="receipt-outline" size={40} color={colors.textMuted} />
                  <Text style={[styles.emptyText, { color: colors.textMuted }]}>暂无记录</Text>
                </BlurView>
              </View>
            ) : (
              filteredRecords.map((record) => {
                const cat = getCategoryInfo(record.category);
                const refund = isRefund(record);
                const tone = refund ? colors.success : cat.color;
                return (
                  <View key={record.id} style={styles.recordCard}>
                    <View style={styles.recordRow}>
                      <TouchableOpacity
                        style={[styles.recordRowTouch, { backgroundColor: colors.cardBg }, refund && { borderWidth: 1, borderColor: `${colors.success}40` }]}
                        onPress={() => handleRecordPress(record)}
                        onLongPress={() => handleDeletePress(record.id)}
                        activeOpacity={0.8}
                      >
                        <BlurView intensity={theme === 'dark' ? 20 : 10} tint={theme} style={[styles.recordBlur, { backgroundColor: 'transparent' }]}>
                          <View style={styles.recordInner}>
                            <View style={[styles.recordIcon, { backgroundColor: `${tone}20` }]}>
                              <Ionicons name={refund ? 'arrow-undo-outline' : (cat.icon as any)} size={16} color={tone} />
                            </View>
                            <View style={styles.recordInfo}>
                              <Text style={[styles.recordSub, { color: colors.text }]}>{refund ? '退款冲账' : record.subCategory}</Text>
                              <Text style={[styles.recordMeta, { color: colors.textMuted }]}>{refund ? (record.note || '冲减已支出') : `${cat.name}${record.note ? ` · ${record.note}` : ''}`}</Text>
                            </View>
                            <View style={styles.recordRight}>
                              <Text style={[styles.recordAmount, { color: refund ? colors.success : colors.danger }]}>
                                {refund ? '+' : '-'}¥{formatAmount(record.amount)}
                              </Text>
                              <Text style={[styles.recordDate, { color: colors.textMuted }]}>{formatDate(record.date)}</Text>
                            </View>
                          </View>
                        </BlurView>
                      </TouchableOpacity>
                    </View>
                    <Pressable
                      style={({ pressed }) => [
                        styles.deleteBtn,
                        pressed && { opacity: 0.6 },
                      ]}
                      onPress={() => handleDeletePress(record.id)}
                      hitSlop={8}
                    >
                      <Ionicons name="trash-outline" size={18} color={colors.danger} />
                    </Pressable>
                  </View>
                );
              })
            )}

            {/* 冲账入口：退款就从这里平账 */}
            <TouchableOpacity
              style={[styles.refundEntry, { borderColor: `${colors.success}55`, backgroundColor: `${colors.success}0F` }]}
              onPress={openRefundModal}
              activeOpacity={0.75}
            >
              <Ionicons name="arrow-undo-outline" size={16} color={colors.success} />
              <Text style={[styles.refundEntryText, { color: colors.success }]}>收到退款？记一笔冲账，支出自动减掉</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* 删除确认弹窗 */}
      <Modal visible={showDeleteModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalBackdrop} onPress={() => setShowDeleteModal(false)} />
          <View style={[styles.modalCardContent, { backgroundColor: colors.modalBg }]}>
            <Ionicons name="trash-outline" size={36} color={colors.danger} style={{ marginBottom: 12 }} />
            <Text style={[styles.modalTitle, { color: colors.text }]}>删除记录</Text>
            <Text style={[styles.modalDesc, { color: colors.textMuted }]}>确定要删除这条记录吗？此操作不可撤销。</Text>
            <View style={styles.modalBtns}>
              <TouchableOpacity
                style={[styles.modalCancel, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' }]}
                onPress={() => setShowDeleteModal(false)}
              >
                <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalConfirm, { backgroundColor: colors.danger, paddingVertical: 14, alignItems: 'center', borderRadius: 12, overflow: 'hidden' }]}
                onPress={handleDeleteConfirm}
              >
                <Text style={[styles.modalConfirmText, { color: '#FFF' }]}>删除</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 编辑弹窗 */}
      <Modal visible={showEditModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalBackdrop} onPress={() => setShowEditModal(false)} />
          <View style={[styles.modalCardContent, { backgroundColor: colors.modalBg }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>{editingRecord && isRefund(editingRecord) ? '编辑冲账' : '编辑记录'}</Text>
            <Text style={[styles.editLabel, { color: colors.textMuted }]}>金额</Text>
            <View style={[styles.editInputRow, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }]}>
              <Text style={[styles.modalCurrency, { color: colors.textMuted }]}>¥</Text>
              <TextInput
                style={[styles.editInput, { color: colors.text }]}
                keyboardType="decimal-pad"
                value={editAmount}
                onChangeText={(v) => setEditAmount(v.replace(/[^\d.]/g, ''))}
                autoFocus
              />
            </View>
            <Text style={[styles.editLabel, { color: colors.textMuted, marginTop: 16 }]}>备注（限20字）</Text>
            <TextInput
              style={[styles.editNoteInput, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)', color: colors.text, borderColor: colors.cardBorder }]}
              value={editNote}
              onChangeText={(v) => setEditNote(v.slice(0, 20))}
              maxLength={20}
              placeholder="补充说明..."
              placeholderTextColor={colors.textMuted}
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity style={[styles.modalCancel, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' }]} onPress={() => setShowEditModal(false)}>
                <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirm} onPress={handleEditConfirm}>
                <LinearGradient colors={['#00B8D4', '#00E5FF']} style={styles.modalConfirmGrad}>
                  <Text style={styles.modalConfirmText}>保存</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 冲账弹窗：退款记一笔，累计支出直接减掉 */}
      <Modal visible={showRefundModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalBackdrop} onPress={() => setShowRefundModal(false)} />
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalKAV}>
            <View style={[styles.modalCardContent, { backgroundColor: colors.modalBg }]}>
              <View style={[styles.refundIconWrap, { backgroundColor: `${colors.success}1A` }]}>
                <Ionicons name="arrow-undo-outline" size={26} color={colors.success} />
              </View>
              <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 8 }]}>退款冲账</Text>
              <Text style={[styles.modalDesc, { color: colors.textMuted, marginBottom: 20 }]}>
                输入退款金额，累计支出自动减掉
              </Text>
              <View style={[styles.modalInputWrapper, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)', borderWidth: 1, borderColor: `${colors.success}40` }]}>
                <Text style={[styles.modalCurrency, { color: colors.success }]}>+¥</Text>
                <TextInput
                  style={[styles.modalInputField, { color: colors.success }]}
                  placeholder="0.00"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                  value={formatMoneyInput(refundAmount)}
                  onChangeText={(v) => setRefundAmount(v.replace(/,/g, ''))}
                  autoFocus
                />
              </View>

              <Text style={[styles.refundFieldLabel, { color: colors.textMuted }]}>冲减哪类支出（可选）</Text>
              <View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.refundCatRow}>
                  <TouchableOpacity
                    style={[styles.refundCatChip, { borderColor: refundCategory === '' ? colors.success : colors.cardBorder, backgroundColor: refundCategory === '' ? `${colors.success}18` : 'transparent' }]}
                    onPress={() => setRefundCategory('')}
                  >
                    <Text style={[styles.refundCatText, { color: refundCategory === '' ? colors.success : colors.textSecondary }]}>不分类</Text>
                  </TouchableOpacity>
                  {RENOVATION_CATEGORIES.map((cat) => (
                    <TouchableOpacity
                      key={cat.id}
                      style={[styles.refundCatChip, { borderColor: refundCategory === cat.id ? cat.color : colors.cardBorder, backgroundColor: refundCategory === cat.id ? `${cat.color}18` : 'transparent' }]}
                      onPress={() => setRefundCategory(refundCategory === cat.id ? '' : cat.id)}
                    >
                      <Text style={[styles.refundCatText, { color: refundCategory === cat.id ? cat.color : colors.textSecondary }]}>{cat.name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              <TextInput
                style={[styles.editNoteInput, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)', color: colors.text, borderColor: colors.cardBorder }]}
                value={refundNote}
                onChangeText={(v) => setRefundNote(v.slice(0, 20))}
                maxLength={20}
                placeholder="退款原因，如：退货（可选）"
                placeholderTextColor={colors.textMuted}
              />

              <View style={styles.modalBtns}>
                <TouchableOpacity style={[styles.modalCancel, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' }]} onPress={() => setShowRefundModal(false)}>
                  <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>取消</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.modalConfirm} onPress={handleRefundConfirm}>
                  <LinearGradient colors={['#00994D', '#00C853']} style={styles.modalConfirmGrad}>
                    <Text style={styles.modalConfirmText}>
                      {refundAmount ? `冲减 ¥${formatMoneyInput(refundAmount)}` : '确认冲账'}
                    </Text>
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* 预算弹窗 */}
      <Modal visible={showBudgetModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalBackdrop} onPress={() => setShowBudgetModal(false)} />
          <View style={[styles.modalCardContent, { backgroundColor: colors.modalBg }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>设置预算</Text>
            <View style={[styles.modalInputWrapper, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }]}>
              <Text style={[styles.modalCurrency, { color: colors.textMuted }]}>¥</Text>
              <TextInput
                style={[styles.modalInputField, { color: colors.text }]}
                placeholder="0.00"
                placeholderTextColor={colors.textMuted}
                keyboardType="decimal-pad"
                value={budgetInput}
                onChangeText={handleBudgetInputChange}
                autoFocus
              />
            </View>
            <View style={styles.modalBtns}>
              <TouchableOpacity style={[styles.modalCancel, { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' }]} onPress={() => setShowBudgetModal(false)}>
                <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirm} onPress={handleSetBudget}>
                <LinearGradient colors={['#00B8D4', '#00E5FF']} style={styles.modalConfirmGrad}>
                  <Text style={styles.modalConfirmText}>确定</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 20, paddingBottom: 80 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 60, marginBottom: 12 },
  title: { fontSize: 28, fontWeight: '700' },
  headerBtns: { flexDirection: 'row', gap: 10 },
  themeBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  budgetBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  monthBar: { marginBottom: 16 },
  monthBarInner: { gap: 8, paddingRight: 12 },
  monthChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: 'transparent' },
  monthChipActive: { borderColor: '#00E5FF' },
  monthChipText: { fontSize: 13, fontWeight: '600' },
  totalCard: { borderRadius: 16, overflow: 'hidden', marginBottom: 16 },
  totalBlur: { padding: 24, alignItems: 'center' },
  totalLabel: { fontSize: 13, marginBottom: 8 },
  totalValue: { fontSize: 42, fontWeight: '700', letterSpacing: -1 },
  totalCount: { fontSize: 13, marginTop: 6 },
  refundBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: 'rgba(0,200,83,0.10)' },
  refundBadgeText: { fontSize: 11, fontWeight: '600' },
  refundEntry: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed' },
  refundEntryText: { fontSize: 13, fontWeight: '600' },
  refundIconWrap: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 12 },
  refundFieldLabel: { fontSize: 12, marginBottom: 8 },
  refundCatRow: { gap: 8, paddingRight: 12, paddingBottom: 16 },
  refundCatChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, borderWidth: 1 },
  refundCatText: { fontSize: 13, fontWeight: '600' },
  modalKAV: { width: '100%', alignItems: 'center' },
  budgetCard: { borderRadius: 14, overflow: 'hidden', marginBottom: 20 },
  budgetBlur: { padding: 16 },
  budgetHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  budgetLabel: { fontSize: 13 },
  budgetAmount: { fontSize: 15, fontWeight: '600' },
  progressBg: { height: 6, borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3 },
  budgetFooter: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  remainingText: { fontSize: 13, fontWeight: '600' },
  percentText: { fontSize: 13 },
  section: { marginBottom: 24 },
  sectionTitle: { fontSize: 15, fontWeight: '600', marginBottom: 12 },
  categoryList: { gap: 8 },
  categoryItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14, borderRadius: 10 },
  catDot: { width: 8, height: 8, borderRadius: 4, marginRight: 10 },
  catName: { flex: 1, fontSize: 14 },
  catAmount: { fontSize: 14, fontWeight: '600' },
  emptyCard: { borderRadius: 14, overflow: 'hidden' },
  emptyBlur: { padding: 40, alignItems: 'center' },
  emptyText: { fontSize: 14, marginTop: 12 },
  recordCard: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, overflow: 'hidden', marginBottom: 8 },
  recordBlur: { flex: 1, overflow: 'hidden', borderRadius: 12 },
  recordRow: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  recordRowTouch: { flex: 1, overflow: 'hidden', borderRadius: 12 },
  recordInner: { flexDirection: 'row', alignItems: 'center', padding: 12 },
  recordIcon: { width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  recordInfo: { flex: 1, marginLeft: 10 },
  recordSub: { fontSize: 14, fontWeight: '600' },
  recordMeta: { fontSize: 11, marginTop: 2 },
  recordRight: { alignItems: 'flex-end', flexDirection: 'row', gap: 12 },
  deleteBtn: { paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' },
  recordAmount: { fontSize: 14, fontWeight: '600' },
  recordDate: { fontSize: 11, marginTop: 2 },
  modalBlur: { padding: 28 },
  modalCardContent: { padding: 28, borderRadius: 16 },
  modalTitle: { fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 24 },
  modalDesc: { fontSize: 14, textAlign: 'center', marginBottom: 24, lineHeight: 20 },
  modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  modalInputWrapper: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 8, marginBottom: 24 },
  modalCurrency: { fontSize: 28, marginRight: 8 },
  modalInputField: { flex: 1, fontSize: 28, fontWeight: '600', paddingVertical: 12, letterSpacing: 1 },
  modalBtns: { flexDirection: 'row', gap: 12, marginTop: 24 },
  modalCancel: { flex: 1, paddingVertical: 14, alignItems: 'center', borderRadius: 12 },
  modalCancelText: { fontSize: 16, fontWeight: '600' },
  modalConfirm: { flex: 1, borderRadius: 12, overflow: 'hidden' },
  modalConfirmGrad: { paddingVertical: 14, alignItems: 'center' },
  modalConfirmText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  editLabel: { fontSize: 13, marginBottom: 8 },
  editInputRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 4 },
  editInput: { flex: 1, fontSize: 24, fontWeight: '600', paddingVertical: 10 },
  editNoteInput: { borderRadius: 10, padding: 12, fontSize: 15, borderWidth: 1 },
});