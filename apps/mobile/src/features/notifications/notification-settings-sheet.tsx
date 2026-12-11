import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Switch, View } from 'react-native';
import Bell from 'lucide-react-native/icons/bell';
import { IconButton } from '../../components/icon-button';
import type { NotificationsApi } from '../../api/notifications';
import { AppText } from '../../components/app-text';
import { colors, radii, spacing } from '../../theme/tokens';
import { ErrorNotice, QuietButton } from '../discovery/discovery-shared';
import { DiscoverySheet } from '../discovery/discovery-sheet';
import type { MessagingRuntime } from '../messaging/messaging-provider';
import { useNotificationDevice } from './notification-provider';
import { NotificationDeviceStatus } from './notification-device-status';

const sheetTitle = (conversationId: string | undefined) =>
  conversationId === undefined ? 'Notifications' : 'Chat notifications';

export function NotificationSettingsButton({
  runtime,
  conversationId,
}: {
  runtime: MessagingRuntime;
  conversationId?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        label={sheetTitle(conversationId)}
        icon={Bell}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
      />
      {open ? (
        <NotificationSettingsSheet
          key={`${runtime.ownerId}:${conversationId ?? 'all'}`}
          ownerId={runtime.ownerId}
          api={runtime.notifications}
          conversationId={conversationId}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

export function NotificationSettingsSheet({
  ownerId,
  api,
  conversationId,
  onClose,
}: {
  ownerId: string;
  api: NotificationsApi;
  conversationId?: string | undefined;
  onClose: () => void;
}) {
  const queries = useQueryClient();
  const device = useNotificationDevice();
  const settingsKey = ['notification-settings', ownerId];
  const preferenceKey = ['conversation-notification', ownerId, conversationId];
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => api.settings(signal),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const preference = useQuery({
    queryKey: preferenceKey,
    queryFn: ({ signal }) => api.conversation(conversationId!, signal),
    enabled: conversationId !== undefined && settings.data?.isAvailable === true,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const alive = useRef(true);
  const writing = useRef(false);
  const operations = useRef(new Set<AbortController>());
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    alive.current = true;
    const pending = operations.current;
    return () => {
      alive.current = false;
      for (const operation of pending) operation.abort();
      pending.clear();
    };
  }, []);
  const mutation = useMutation({
    // Keep server state in owner-keyed queries, not a retained history of setting attempts.
    gcTime: 0,
    networkMode: 'always',
    retry: false,
    mutationFn: async ({ kind, value }: { kind: 'PAUSE' | 'CHAT'; value: boolean }) => {
      if (!onlineManager.isOnline()) throw new Error('Go online to save notification preferences.');
      const controller = new AbortController();
      operations.current.add(controller);
      try {
        if (kind === 'CHAT' && value) {
          await device.enable();
          if (!alive.current || controller.signal.aborted)
            throw new Error('Notification settings closed.');
        }
        return kind === 'PAUSE'
          ? await api.saveSettings(value, controller.signal)
          : await api.saveConversation(conversationId!, value, controller.signal);
      } finally {
        operations.current.delete(controller);
      }
    },
    onSuccess: (saved, { kind }) => {
      if (!alive.current) return;
      queries.setQueryData(kind === 'PAUSE' ? settingsKey : preferenceKey, saved);
      setNotice(
        saved.isDeliveryReady
          ? 'Preference saved.'
          : 'Preference saved. Push setup is still pending.',
      );
    },
    onError: () => {
      if (!alive.current) return;
      // A timeout may have committed. Refetch desired state; never claim an optimistic save.
      void queries.invalidateQueries({ queryKey: settingsKey });
      void queries.invalidateQueries({ queryKey: preferenceKey });
    },
    onSettled: () => {
      writing.current = false;
    },
  });
  const save = (kind: 'PAUSE' | 'CHAT', value: boolean) => {
    if (writing.current) return;
    writing.current = true;
    setNotice(null);
    mutation.mutate({ kind, value });
  };
  const available = settings.data?.isAvailable === true;
  const busy = mutation.isPending;
  const error =
    mutation.error?.message ?? settings.error?.message ?? preference.error?.message ?? null;
  return (
    <DiscoverySheet title={sheetTitle(conversationId)} onClose={onClose} busy={busy}>
      <AppText variant="title">Your attention. Your rules.</AppText>
      <AppText>
        Every chat starts silent. Opt in to the ones you want on your radar—your choices sync across
        your account.
      </AppText>
      {settings.isPending ? (
        <AppText accessibilityRole="progressbar">Loading notification preferences…</AppText>
      ) : !available ? (
        <AppText>Push setup pending. Messaging still works.</AppText>
      ) : !settings.data?.isDeliveryReady ? (
        <AppText>Preferences can be saved, but push delivery is not configured yet.</AppText>
      ) : null}
      {conversationId === undefined ? null : (
        <SwitchCard
          label="Notify me for this chat"
          caption={
            preference.data?.isEnabled
              ? 'Selected for alerts. Account pause and device permissions still apply.'
              : 'Silent: no push alerts or notification-tray entries.'
          }
          checked={preference.data?.isEnabled === true}
          disabled={!available || preference.data === undefined || busy}
          busy={busy}
          onChange={(value) => save('CHAT', value)}
        />
      )}
      <SwitchCard
        label="Pause all chat notifications"
        caption="Pausing keeps your individual chat choices. Resuming won’t replay missed alerts."
        checked={settings.data?.isPaused === true}
        disabled={!available || busy}
        busy={busy}
        onChange={(value) => save('PAUSE', value)}
      />
      <AppText variant="caption">
        When push is connected, alerts will say “New message on Merge.” No names or message
        previews.
      </AppText>
      <NotificationDeviceStatus
        canEnable={preference.data?.isEnabled === true && settings.data?.isDeliveryReady === true}
      />
      <ErrorNotice message={error} />
      {notice === null ? null : <AppText accessibilityLiveRegion="polite">{notice}</AppText>}
      {error === null ? null : (
        <QuietButton
          label="Refresh notification preferences"
          disabled={busy}
          onPress={() => {
            void settings.refetch();
            if (available && conversationId !== undefined) void preference.refetch();
          }}
        />
      )}
    </DiscoverySheet>
  );
}
function SwitchCard({
  label,
  caption,
  checked,
  disabled,
  busy,
  onChange,
}: {
  label: string;
  caption: string;
  checked: boolean;
  disabled: boolean;
  busy: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <View style={styles.card}>
      <Pressable
        style={styles.row}
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityState={{ checked, disabled, busy }}
        disabled={disabled}
        onPress={() => onChange(!checked)}
      >
        <AppText variant="button" style={styles.label}>
          {label}
        </AppText>
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Switch
            value={checked}
            disabled={disabled}
            trackColor={{ false: colors.border, true: colors.plum }}
          />
        </View>
      </Pressable>
      <AppText variant="caption">{caption}</AppText>
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  label: { flex: 1 },
});
