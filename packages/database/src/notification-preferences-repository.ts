import { asc, eq, sql } from 'drizzle-orm';
import { queryRows, requireRow, type Database } from './client.js';
import { withConversation } from './messaging-repository.js';
import { users } from './schema.js';

type Settings = { isPaused: boolean; revision: number };
type Preference = { isEnabled: boolean; revision: number };

export function buildNotificationSettingsUpdate(ownerId: string, isPaused: boolean) {
  return sql`insert into notification_settings (user_id, is_paused) values (${ownerId}::uuid, ${isPaused})
    on conflict (user_id) do update set is_paused = excluded.is_paused,
    revision = notification_settings.revision + case when notification_settings.is_paused is distinct from excluded.is_paused then 1 else 0 end
    returning is_paused as "isPaused", revision`;
}
export function buildConversationNotificationUpdate(
  ownerId: string,
  conversationId: string,
  isEnabled: boolean,
) {
  return sql`insert into conversation_notification_preferences (user_id, conversation_id, is_enabled)
    values (${ownerId}::uuid, ${conversationId}::uuid, ${isEnabled})
    on conflict (conversation_id, user_id) do update set is_enabled = excluded.is_enabled,
    revision = conversation_notification_preferences.revision + case when conversation_notification_preferences.is_enabled is distinct from excluded.is_enabled then 1 else 0 end
    returning is_enabled as "isEnabled", revision`;
}
export function buildCancelNotificationJobs(ownerId: string, conversationId?: string) {
  // Receipt work for ACCEPTED attempts is deliberately untouched.
  return sql`update message_notification_jobs set status = 'CANCELLED', terminal_at = clock_timestamp(), claim_id = null, leased_until = null
    where recipient_id = ${ownerId}::uuid and status in ('PENDING', 'LEASED')
    ${conversationId === undefined ? sql`` : sql`and message_id in (select id from messages where conversation_id = ${conversationId}::uuid)`}`;
}
async function readSettings(database: Database, ownerId: string): Promise<Settings> {
  const [row] = await queryRows<Settings>(
    database,
    sql`select is_paused as "isPaused", revision from notification_settings where user_id = ${ownerId}::uuid`,
  );
  return row ?? { isPaused: false, revision: 0 };
}
async function readPreference(
  database: Database,
  ownerId: string,
  conversationId: string,
): Promise<Preference> {
  const [row] = await queryRows<Preference>(
    database,
    sql`select is_enabled as "isEnabled", revision from conversation_notification_preferences
    where user_id = ${ownerId}::uuid and conversation_id = ${conversationId}::uuid`,
  );
  return row ?? { isEnabled: false, revision: 0 };
}
export function createNotificationPreferencesRepository(database: Database) {
  return {
    settings: (ownerId: string) => readSettings(database, ownerId),
    saveSettings: (ownerId: string, isPaused: boolean) =>
      database.transaction(async (tx) => {
        // Same user-lock ordering as message sends and safety changes; no provider call in this transaction.
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, ownerId))
          .orderBy(asc(users.id))
          .for('update');
        const previous = await readSettings(tx, ownerId);
        const changed =
          previous.revision === 0 && !isPaused
            ? [previous]
            : await queryRows<Settings>(tx, buildNotificationSettingsUpdate(ownerId, isPaused));
        if (isPaused) await tx.execute(buildCancelNotificationJobs(ownerId));
        return requireRow(changed, 'Notification settings were not persisted.');
      }),
    conversation: (ownerId: string, conversationId: string) =>
      withConversation(database, ownerId, conversationId, 'share', (tx) =>
        readPreference(tx, ownerId, conversationId),
      ),
    saveConversation: (ownerId: string, conversationId: string, isEnabled: boolean) =>
      withConversation(database, ownerId, conversationId, 'update', async (tx) => {
        const previous = await readPreference(tx, ownerId, conversationId);
        const changed =
          previous.revision === 0 && !isEnabled
            ? [previous]
            : await queryRows<Preference>(
                tx,
                buildConversationNotificationUpdate(ownerId, conversationId, isEnabled),
              );
        if (!isEnabled) await tx.execute(buildCancelNotificationJobs(ownerId, conversationId));
        return requireRow(changed, 'Conversation notification preference was not persisted.');
      }),
  };
}
export type NotificationPreferencesRepository = ReturnType<
  typeof createNotificationPreferencesRepository
>;
