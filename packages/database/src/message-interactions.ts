import type {
  InteractionChangesQuery,
  MessageContext,
  ReactionKind,
  SetMessageReaction,
} from '@pro-date/contracts';
import { sql } from 'drizzle-orm';
import { queryRows, requireRow, type Transaction } from './client.js';
import { conflict, notFound, rateLimited } from './discovery-repository.js';

export interface InteractionFeatures {
  repliesEnabled?: boolean;
  reactionsEnabled?: boolean;
}
export function reactionNeedsWrite(
  current: { reaction: ReactionKind | null; revision: number } | null,
  input: SetMessageReaction,
): boolean {
  const revision = current?.revision ?? 0;
  const same = (current?.reaction ?? null) === input.reaction;
  if (revision === input.expectedRevision) return !same;
  if (revision === input.expectedRevision + 1 && same) return false;
  throw conflict('Refresh this message before changing its reaction.');
}
export function buildInteractionChangesQuery(id: string, query: InteractionChangesQuery) {
  return sql`select message_id as "messageId", revision::float8 as revision from message_interaction_events
    where conversation_id = ${id}::uuid and revision > ${query.afterRevision}
    order by revision asc limit ${query.limit + 1}`;
}
export async function readInteractionRevision(tx: Transaction, id: string) {
  const [counter] = await queryRows<{ revision: number }>(
    tx,
    sql`select revision::float8 as revision from conversation_interactions where conversation_id = ${id}::uuid`,
  );
  return counter?.revision ?? 0;
}
export async function readMessageContexts(
  tx: Transaction,
  id: string,
  ids: string[],
  features: InteractionFeatures,
) {
  const idsSQL = sql.join(
    ids.map((value) => sql`${value}::uuid`),
    sql`, `,
  );
  const rows = await queryRows<{
    messageId: string;
    targetId: string | null;
    senderId: string | null;
    excerpt: string | null;
  }>(
    tx,
    sql`
    select m.id as "messageId", ${features.repliesEnabled ? sql`target.id as "targetId", target.sender_id as "senderId", left(target.body, 120) as excerpt` : sql`null::uuid as "targetId", null::uuid as "senderId", null::text as excerpt`}
    from messages m ${features.repliesEnabled ? sql`left join message_replies r on r.message_id = m.id and r.conversation_id = m.conversation_id left join messages target on target.id = r.reply_to_message_id and target.conversation_id = m.conversation_id` : sql``}
    where m.conversation_id = ${id}::uuid and m.id in (${idsSQL})
  `,
  );
  const data = rows.map(({ messageId, targetId, senderId, excerpt }): MessageContext => ({
    messageId,
    revision: 0,
    replyTo:
      targetId === null ? null : { messageId: targetId, senderId: senderId!, excerpt: excerpt! },
    reactions: [],
  }));
  if (!features.reactionsEnabled) return { data, revision: 0 };
  const reactions = await queryRows<{
    messageId: string;
    userId: string;
    reaction: ReactionKind | null;
    revision: number;
    changedRevision: number;
  }>(
    tx,
    sql`select message_id as "messageId", user_id as "userId", kind as reaction, revision::float8 as revision, changed_revision::float8 as "changedRevision" from message_reactions where conversation_id = ${id}::uuid and message_id in (${idsSQL}) order by user_id`,
  );
  const byId = new Map(data.map((context) => [context.messageId, context]));
  for (const { messageId, userId, reaction, revision, changedRevision } of reactions) {
    const context = byId.get(messageId);
    if (context !== undefined) {
      context.revision = Math.max(context.revision, changedRevision);
      context.reactions.push({ userId, reaction, revision });
    }
  }
  return { data, revision: await readInteractionRevision(tx, id) };
}

export async function writeReaction(
  tx: Transaction,
  viewerId: string,
  id: string,
  messageId: string,
  input: SetMessageReaction,
) {
  const [target] = await queryRows(
    tx,
    sql`select id from messages where conversation_id = ${id}::uuid and id = ${messageId}::uuid`,
  );
  if (target === undefined) throw notFound('This message is no longer available.');
  const [current] = await queryRows<{ reaction: ReactionKind | null; revision: number }>(
    tx,
    sql`select kind as reaction, revision::float8 as revision from message_reactions where conversation_id = ${id}::uuid and message_id = ${messageId}::uuid and user_id = ${viewerId}::uuid`,
  );
  if (!reactionNeedsWrite(current ?? null, input)) return;
  const [recent] = await queryRows<{ count: number }>(
    tx,
    sql`select count(*)::integer as count from message_interaction_events where actor_id = ${viewerId}::uuid and created_at > clock_timestamp() - interval '1 minute'`,
  );
  if ((recent?.count ?? 0) >= 60)
    throw rateLimited('Take a moment before changing another reaction.');
  const counters = await queryRows<{ revision: number }>(
    tx,
    sql`insert into conversation_interactions(conversation_id,revision) values (${id}::uuid,1) on conflict(conversation_id) do update set revision = conversation_interactions.revision + 1 returning revision::float8 as revision`,
  );
  const { revision } = requireRow(counters, 'Reaction revision persistence failed.');
  await tx.execute(
    sql`insert into message_reactions(conversation_id,message_id,user_id,kind,revision,changed_revision) values (${id}::uuid,${messageId}::uuid,${viewerId}::uuid,${input.reaction},${(current?.revision ?? 0) + 1},${revision}) on conflict(message_id,user_id) do update set kind = excluded.kind, revision = excluded.revision, changed_revision = excluded.changed_revision`,
  );
  await tx.execute(
    sql`insert into message_interaction_events(conversation_id,revision,message_id,actor_id) values (${id}::uuid,${revision},${messageId}::uuid,${viewerId}::uuid)`,
  );
}
