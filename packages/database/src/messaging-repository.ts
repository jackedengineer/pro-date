import {
  CONVERSATION_UNAVAILABLE,
  type InteractionChangesQuery,
  type Message,
  type MessageHistoryQuery,
  type SendMessage,
  type SetMessageReaction,
} from '@pro-date/contracts';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import { queryRows, requireRow, type Database, type Transaction } from './client.js';
import {
  conflict,
  DiscoveryError,
  rateLimited,
  type PagePosition,
} from './discovery-repository.js';
import { matches, messageOutbox, messageReplies, messages, users } from './schema.js';
import { buildEnqueueNotifications } from './notification-job-repository.js';
import {
  buildInteractionChangesQuery,
  readInteractionRevision,
  readMessageContexts,
  writeReaction,
  type InteractionFeatures,
} from './message-interactions.js';

export interface ConversationRecord {
  id: string;
  memberId: string;
  displayName: string;
  photoPublicId: string | null;
  photoVersion: number | null;
  createdAt: string;
  activityAt: string;
  lastMessage: Message | null;
}
const noBlocks = sql`not exists (select 1 from user_blocks b where
  (b.user_id = m.first_user_id and b.blocked_user_id = m.second_user_id) or
  (b.user_id = m.second_user_id and b.blocked_user_id = m.first_user_id))`;
export function buildConversationAccessQuery(viewerId: string, conversationId: string) {
  return sql`select m.* from matches m where m.id = ${conversationId}::uuid
    and (m.first_user_id = ${viewerId}::uuid or m.second_user_id = ${viewerId}::uuid)
    and m.unmatched_at is null and ${noBlocks}`;
}

const messageSelection = sql`id, conversation_id as "conversationId", sender_id as "senderId",
  client_id as "clientId", sequence, body,
  to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt"`;
export function buildMessageHistoryQuery(
  conversationId: string,
  query: MessageHistoryQuery,
  beforeSequence?: number,
) {
  return sql`select ${messageSelection} from messages where conversation_id = ${conversationId}::uuid
    ${beforeSequence === undefined ? sql`` : sql`and sequence < ${beforeSequence}`}
    ${query.afterSequence === undefined ? sql`` : sql`and sequence > ${query.afterSequence}`}
    order by ${query.afterSequence === undefined ? sql`sequence desc` : sql`sequence asc`}
    limit ${query.limit + 1}`;
}

/**
 * Opens a transaction, proves the viewer still belongs to the conversation, then runs the work.
 * Share/update locks use the same member ordering as block/report and match creation.
 * Access is rechecked after acquiring locks, making a committed block authoritative.
 */
export const withConversation = <Result>(
  database: Database,
  viewerId: string,
  id: string,
  lock: 'share' | 'update',
  run: (tx: Transaction, match: typeof matches.$inferSelect) => Result | Promise<Result>,
) =>
  database.transaction(async (tx) => {
    const [candidate] = await tx
      .select()
      .from(matches)
      .where(
        and(
          eq(matches.id, id),
          sql`(${matches.firstUserId} = ${viewerId}::uuid or ${matches.secondUserId} = ${viewerId}::uuid)`,
        ),
      )
      .limit(1);
    if (candidate === undefined) throw unavailable();
    await tx
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.id, [candidate.firstUserId, candidate.secondUserId]))
      .orderBy(asc(users.id))
      .for(lock);
    const accessible = await queryRows(tx, buildConversationAccessQuery(viewerId, id));
    if (accessible.length === 0) throw unavailable();
    const [current] = await tx.select().from(matches).where(eq(matches.id, id)).for(lock);
    if (current === undefined || current.unmatchedAt !== null) throw unavailable();
    return run(tx, current);
  });
const unavailable = () =>
  new DiscoveryError(CONVERSATION_UNAVAILABLE, 404, 'This conversation is no longer available.');
const featureUnavailable = (feature: string) =>
  new DiscoveryError('PROFILE_UNAVAILABLE', 503, `${feature} unavailable right now.`);
const toMessage = (row: typeof messages.$inferSelect): Message => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
});

interface ConversationRow extends Omit<ConversationRecord, 'lastMessage'>, Record<string, unknown> {
  lastId: string | null;
  lastSenderId: string;
  lastClientId: string;
  lastSequence: number;
  lastBody: string;
  lastCreatedAt: string;
}
async function findConversations(
  database: Database,
  viewerId: string,
  filter: { id?: string; position?: PagePosition | undefined; limit: number },
) {
  const { id, position, limit } = filter;
  // One lead photo and one latest message per row; no full profile/media payload.
  const rows = await queryRows<ConversationRow>(
    database,
    sql`select m.id, p.user_id as "memberId", coalesce(p.display_name, 'Member') as "displayName",
    ph.provider_public_id as "photoPublicId", ph.provider_version::float8 as "photoVersion",
    to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt",
    to_char(coalesce(last.created_at, m.created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "activityAt",
    last.id as "lastId", last.sender_id as "lastSenderId", last.client_id as "lastClientId",
    last.sequence as "lastSequence", last.body as "lastBody",
    to_char(last.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "lastCreatedAt"
    from matches m join profiles p on p.user_id = case when m.first_user_id = ${viewerId}::uuid then m.second_user_id else m.first_user_id end
    left join lateral (select provider_public_id, provider_version from profile_photos where user_id = p.user_id order by position limit 1) ph on true
    left join lateral (select * from messages where conversation_id = m.id order by sequence desc limit 1) last on true
    where (m.first_user_id = ${viewerId}::uuid or m.second_user_id = ${viewerId}::uuid)
    and m.unmatched_at is null and ${noBlocks}
    ${id === undefined ? sql`` : sql`and m.id = ${id}::uuid`}
    ${position?.at === undefined ? sql`` : sql`and (coalesce(last.created_at, m.created_at), m.id) < (${position.at}::timestamptz, ${position.id}::uuid)`}
    order by coalesce(last.created_at, m.created_at) desc, m.id desc limit ${limit + 1}`,
  );
  return rows.map(
    ({
      lastId,
      lastSenderId,
      lastClientId,
      lastSequence,
      lastBody,
      lastCreatedAt,
      ...conversation
    }): ConversationRecord => ({
      ...conversation,
      lastMessage:
        lastId === null
          ? null
          : {
              id: lastId,
              conversationId: conversation.id,
              senderId: lastSenderId,
              clientId: lastClientId,
              sequence: lastSequence,
              body: lastBody,
              createdAt: lastCreatedAt,
            },
    }),
  );
}
export function createMessagingRepository(
  database: Database,
  features: InteractionFeatures & {
    notificationsEnabled: boolean;
    expoProjectId: string | null;
  } = { notificationsEnabled: false, expoProjectId: null },
) {
  return {
    capabilities: (viewerId: string, id: string) =>
      withConversation(database, viewerId, id, 'share', () => ({
        replies: features.repliesEnabled === true,
        reactions: features.reactionsEnabled === true,
      })),
    contexts: (viewerId: string, id: string, ids: string[]) =>
      withConversation(database, viewerId, id, 'share', async (tx) => {
        if (!features.repliesEnabled && !features.reactionsEnabled)
          throw featureUnavailable('Message context is');
        return readMessageContexts(tx, id, ids, features);
      }),
    setReaction: (viewerId: string, id: string, messageId: string, input: SetMessageReaction) =>
      withConversation(database, viewerId, id, 'update', async (tx) => {
        if (!features.reactionsEnabled) throw featureUnavailable('Reactions are');
        await writeReaction(tx, viewerId, id, messageId, input);
        const { data } = await readMessageContexts(tx, id, [messageId], features);
        if (data[0] === undefined) throw unavailable();
        return data[0];
      }),
    interactionChanges: (viewerId: string, id: string, query: InteractionChangesQuery) =>
      withConversation(database, viewerId, id, 'share', async (tx) => {
        if (!features.reactionsEnabled) throw featureUnavailable('Reactions are');
        const rows = await queryRows<{ messageId: string; revision: number }>(
          tx,
          buildInteractionChangesQuery(id, query),
        );
        const ids = [...new Set(rows.slice(0, query.limit).map((row) => row.messageId))];
        // The empty-page watermark is read under the same membership locks as populated pages.
        const page =
          ids.length > 0
            ? await readMessageContexts(tx, id, ids, features)
            : { data: [], revision: await readInteractionRevision(tx, id) };
        if (query.afterRevision > page.revision)
          throw new DiscoveryError(
            'INVALID_CURSOR',
            422,
            'Refresh this conversation to synchronize reactions.',
          );
        return {
          data: page.data,
          latestRevision: page.revision,
          nextRevision: rows.length > query.limit ? rows[query.limit - 1]!.revision : page.revision,
        };
      }),
    conversations: (viewerId: string, limit: number, position?: PagePosition) =>
      findConversations(database, viewerId, { limit, position }),
    conversation: (viewerId: string, id: string) =>
      withConversation(database, viewerId, id, 'share', async (tx) => {
        const [conversation] = await findConversations(tx, viewerId, { id, limit: 20 });
        if (conversation === undefined) throw unavailable();
        return conversation;
      }),
    history: (viewerId: string, id: string, query: MessageHistoryQuery, beforeSequence?: number) =>
      withConversation(database, viewerId, id, 'share', async (tx, match) => ({
        rows: await queryRows<Message>(tx, buildMessageHistoryQuery(id, query, beforeSequence)),
        latestSequence: match.lastMessageSequence,
      })),
    send: (viewerId: string, id: string, input: SendMessage): Promise<Message> =>
      withConversation(database, viewerId, id, 'update', async (tx, match) => {
        const { body, clientId, replyToMessageId } = input;
        if (replyToMessageId !== undefined && !features.repliesEnabled)
          throw featureUnavailable('Replies are');
        const [existing] = await tx
          .select()
          .from(messages)
          .where(and(eq(messages.senderId, viewerId), eq(messages.clientId, clientId)))
          .limit(1);
        if (existing !== undefined) {
          const [target] = features.repliesEnabled
            ? await queryRows<{ replyToMessageId: string }>(
                tx,
                sql`select reply_to_message_id as "replyToMessageId" from message_replies where message_id = ${existing.id}::uuid`,
              )
            : [];
          if (
            existing.conversationId !== id ||
            existing.body !== body ||
            target?.replyToMessageId !== replyToMessageId
          )
            throw conflict('That message identifier was already used.');
          return toMessage(existing);
        }
        if (replyToMessageId !== undefined) {
          const [target] = await queryRows(
            tx,
            sql`select id from messages where conversation_id = ${id}::uuid and id = ${replyToMessageId}::uuid and sequence <= ${match.lastMessageSequence}`,
          );
          if (target === undefined)
            throw new DiscoveryError(
              'VALIDATION_ERROR',
              422,
              'Choose a saved message in this conversation to reply to.',
            );
        }
        const [recent] = await queryRows<{ count: number }>(
          tx,
          sql`
          select count(*)::integer as count from messages where sender_id = ${viewerId}::uuid
          and created_at > clock_timestamp() - interval '1 minute'`,
        );
        if (recent!.count >= 60) throw rateLimited('Take a moment before sending another message.');
        const sequence = match.lastMessageSequence + 1;
        await tx.update(matches).set({ lastMessageSequence: sequence }).where(eq(matches.id, id));
        const created = await tx
          .insert(messages)
          .values({ conversationId: id, senderId: viewerId, clientId, body, sequence })
          .returning();
        const message = requireRow(created, 'Message persistence failed.');
        if (replyToMessageId !== undefined)
          await tx
            .insert(messageReplies)
            .values({ messageId: message.id, conversationId: id, replyToMessageId });
        await tx.insert(messageOutbox).values({ messageId: message.id });
        if (features.notificationsEnabled && features.expoProjectId !== null) {
          const recipientId =
            match.firstUserId === viewerId ? match.secondUserId : match.firstUserId;
          await tx.execute(
            buildEnqueueNotifications(message.id, recipientId, features.expoProjectId),
          );
        }
        return toMessage(message);
      }),
    unmatch: (viewerId: string, id: string) =>
      withConversation(database, viewerId, id, 'update', async (tx) => {
        await tx.update(matches).set({ unmatchedAt: new Date() }).where(eq(matches.id, id));
      }),
    canAccess: async (viewerId: string, id: string) =>
      (await queryRows(database, buildConversationAccessQuery(viewerId, id))).length > 0,
    claimEvents: () =>
      queryRows<{
        messageId: string;
        conversationId: string;
        sequence: number;
        firstUserId: string;
        secondUserId: string;
      }>(
        database,
        sql`with pending as (
        select message_id from message_outbox where published_at is null
        and (leased_until is null or leased_until < clock_timestamp())
        order by created_at limit 50 for update skip locked
      ), claimed as (
        update message_outbox o set leased_until = clock_timestamp() + interval '30 seconds'
        from pending p where o.message_id = p.message_id returning o.message_id
      ) select msg.id as "messageId", msg.conversation_id as "conversationId", msg.sequence,
        m.first_user_id as "firstUserId", m.second_user_id as "secondUserId"
        from claimed c join messages msg on msg.id = c.message_id join matches m on m.id = msg.conversation_id`,
      ),
    completeEvent: async (messageId: string) => {
      await database
        .update(messageOutbox)
        .set({ publishedAt: new Date(), leasedUntil: null })
        .where(eq(messageOutbox.messageId, messageId));
    },
    claimInteractionEvents: async () => {
      if (!features.reactionsEnabled) return [];
      return queryRows<{
        conversationId: string;
        revision: number;
        firstUserId: string;
        secondUserId: string;
      }>(
        database,
        sql`with pending as (
        select conversation_id,revision from message_interaction_events where published_at is null and (leased_until is null or leased_until < clock_timestamp()) order by created_at limit 50 for update skip locked
      ), claimed as (
        update message_interaction_events e set leased_until = clock_timestamp() + interval '30 seconds' from pending p where e.conversation_id = p.conversation_id and e.revision = p.revision returning e.conversation_id,e.revision
      ) select c.conversation_id as "conversationId", c.revision::float8 as revision, m.first_user_id as "firstUserId", m.second_user_id as "secondUserId" from claimed c join matches m on m.id = c.conversation_id`,
      );
    },
    completeInteractionEvent: async (id: string, revision: number) => {
      await database.execute(
        sql`update message_interaction_events set published_at = clock_timestamp(), leased_until = null where conversation_id = ${id}::uuid and revision = ${revision}`,
      );
    },
  };
}
export type MessagingRepository = ReturnType<typeof createMessagingRepository>;
