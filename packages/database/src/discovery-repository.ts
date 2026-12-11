import type {
  DiscoveryProfile,
  DiscoveryQuery,
  InboxQuery,
  PullRequestReceipt,
  ReportProfile,
  SendPullRequest,
} from '@pro-date/contracts';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import { queryRows, requireRow, type Database, type Transaction } from './client.js';
import {
  matches,
  profilePasses,
  profilePhotos,
  profilePromptAnswers,
  profileReports,
  pullRequests,
  userBlocks,
  users,
} from './schema.js';

export class DiscoveryError extends Error {
  constructor(
    readonly code:
      | 'NOT_FOUND'
      | 'CONVERSATION_UNAVAILABLE'
      | 'CONFLICT'
      | 'INVALID_CURSOR'
      | 'RATE_LIMITED'
      | 'VALIDATION_ERROR'
      | 'PROFILE_UNAVAILABLE',
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'DiscoveryError';
  }
}
export const notFound = (message: string) => new DiscoveryError('NOT_FOUND', 404, message);
export const conflict = (message: string) => new DiscoveryError('CONFLICT', 409, message);
export const rateLimited = (message: string) => new DiscoveryError('RATE_LIMITED', 429, message);

export interface PagePosition {
  ceiling: string;
  at?: string;
  id?: string;
}
export interface PublicProfileRecord
  extends Omit<DiscoveryProfile, 'photos' | 'prompts'>, Record<string, unknown> {
  cursorAt: string;
}
export interface IncomingRequestRecord extends PublicProfileRecord {
  requestId: string;
  requestAt: string;
  comment: string;
  targetType: 'PHOTO' | 'PROMPT';
  targetId: string;
  photoPublicId: string | null;
  photoVersion: number | null;
  promptId: string | null;
  promptAnswer: string | null;
}
export interface MatchRecord extends PublicProfileRecord {
  matchId: string;
  matchAt: string;
}

const publicSelection = sql`
  p.user_id as "userId", p.display_name as "displayName",
  date_part('year', age(current_date, p.birth_date))::integer as age,
  concat_ws(', ', p.location_locality, nullif(p.location_region, p.location_locality)) as "locationLabel",
  case when p.is_gender_visible then p.gender_identity else null end as "genderIdentity",
  case when p.are_pronouns_visible then p.pronouns else null end as pronouns,
  case when p.is_height_visible then p.height_cm else null end as "heightCm",
  p.relationship_intent as "relationshipIntent",
  to_char(p.published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "cursorAt"`;

function publicAvailability(viewerId: string) {
  return sql`p.user_id <> ${viewerId}::uuid and p.published_at is not null
    and u.onboarding_status = 'COMPLETE' and p.display_name is not null
    and p.birth_date <= current_date - interval '18 years'
    and p.gender_identity is not null and p.relationship_intent is not null
    and p.location is not null and p.location_locality is not null
    and (select count(*) from profile_photos ph where ph.user_id = p.user_id) >= 4
    and (select count(*) from profile_prompt_answers pa where pa.user_id = p.user_id) = 3
    and not exists (select 1 from user_blocks b where
      (b.user_id = ${viewerId}::uuid and b.blocked_user_id = p.user_id) or
      (b.blocked_user_id = ${viewerId}::uuid and b.user_id = p.user_id))`;
}

// Do not guess a dating category from an arbitrary self-description.
// Custom/questioning identities are eligible when the other member selects every audience.
function audience(identity: ReturnType<typeof sql>, preferences: ReturnType<typeof sql>) {
  return sql`(case lower(${identity}) when 'woman' then 'WOMEN' when 'man' then 'MEN'
    when 'non-binary' then 'NON_BINARY_PEOPLE' when 'genderfluid' then 'NON_BINARY_PEOPLE'
    when 'agender' then 'NON_BINARY_PEOPLE' else null end = any(${preferences})
    or ${preferences} @> ARRAY['WOMEN', 'MEN', 'NON_BINARY_PEOPLE']::varchar[])`;
}

function discoveryEligibility(viewerId: string, query: DiscoveryQuery) {
  return sql`${publicAvailability(viewerId)}
    and viewer.published_at is not null
    and p.birth_date <= current_date - make_interval(years => ${query.minAge})
    and p.birth_date > current_date - make_interval(years => ${query.maxAge + 1})
    and ST_DWithin(p.location, viewer.location, ${query.radiusKm * 1000})
    and ${audience(sql`p.gender_identity`, sql`viewer.interested_in`)}
    and ${audience(sql`viewer.gender_identity`, sql`p.interested_in`)}
    and not exists (select 1 from profile_passes ps where ps.user_id = ${viewerId}::uuid and ps.passed_user_id = p.user_id)
    and not exists (select 1 from pull_requests pr where
      (pr.sender_user_id = ${viewerId}::uuid and pr.recipient_user_id = p.user_id) or
      (pr.recipient_user_id = ${viewerId}::uuid and pr.sender_user_id = p.user_id))
    and not exists (select 1 from matches m where
      (m.first_user_id = ${viewerId}::uuid and m.second_user_id = p.user_id) or
      (m.second_user_id = ${viewerId}::uuid and m.first_user_id = p.user_id))`;
}

export function buildDiscoveryQuery(
  viewerId: string,
  query: DiscoveryQuery,
  position: PagePosition,
) {
  return sql`select ${publicSelection} from profiles p join users u on u.id = p.user_id
    join profiles viewer on viewer.user_id = ${viewerId}::uuid
    where ${discoveryEligibility(viewerId, query)} and p.published_at <= ${position.ceiling}::timestamptz
    ${position.at === undefined ? sql`` : sql`and (p.published_at, p.user_id) < (${position.at}::timestamptz, ${position.id}::uuid)`}
    order by p.published_at desc, p.user_id desc limit ${query.limit + 1}`;
}

export function buildPublicProfilesQuery(viewerId: string, userIds: string[]) {
  return sql`select ${publicSelection} from profiles p join users u on u.id = p.user_id
    where ${publicAvailability(viewerId)} and p.user_id in (${sql.join(
      userIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})`;
}

async function lockPair(transaction: Transaction, firstId: string, secondId: string) {
  if (firstId === secondId) throw conflict('Choose another member.');
  const pair = await transaction
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.id, [firstId, secondId]))
    .orderBy(asc(users.id))
    .for('update');
  if (pair.length !== 2) throw notFound('This profile is unavailable.');
}

async function requirePublicPair(transaction: Transaction, viewerId: string, otherId: string) {
  const other = await queryRows(transaction, buildPublicProfilesQuery(viewerId, [otherId]));
  const viewer = await queryRows(
    transaction,
    sql`select 1 from profiles where user_id = ${viewerId}::uuid and published_at is not null`,
  );
  if (other.length === 0 || viewer.length === 0) throw notFound('This profile is unavailable.');
}

async function receipt(
  transaction: Transaction,
  record: typeof pullRequests.$inferSelect,
): Promise<PullRequestReceipt> {
  const [first, second] = [record.senderUserId, record.recipientUserId].sort();
  const [match] = await transaction
    .select({ id: matches.id })
    .from(matches)
    .where(and(eq(matches.firstUserId, first!), eq(matches.secondUserId, second!)))
    .limit(1);
  return { id: record.id, status: record.status, matchId: match?.id ?? null };
}

/** Blocking twice keeps the first block. */
const insertBlock = (transaction: Transaction, userId: string, blockedUserId: string) =>
  transaction.insert(userBlocks).values({ userId, blockedUserId }).onConflictDoNothing();

export function createDiscoveryRepository(database: Database) {
  return {
    browse: (viewerId: string, query: DiscoveryQuery, position: PagePosition) =>
      queryRows<PublicProfileRecord>(database, buildDiscoveryQuery(viewerId, query, position)),
    media: async (userIds: string[]) => {
      if (userIds.length === 0) return { photos: [], prompts: [] };
      const [photos, prompts] = await Promise.all([
        database
          .select()
          .from(profilePhotos)
          .where(inArray(profilePhotos.userId, userIds))
          .orderBy(asc(profilePhotos.position)),
        database
          .select()
          .from(profilePromptAnswers)
          .where(inArray(profilePromptAnswers.userId, userIds))
          .orderBy(asc(profilePromptAnswers.position)),
      ]);
      return { photos, prompts };
    },
    inbox: (viewerId: string, query: InboxQuery, position: PagePosition) =>
      queryRows<IncomingRequestRecord>(
        database,
        sql`select ${publicSelection},
        pr.id as "requestId", to_char(pr.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "requestAt",
        pr.comment, pr.target_type as "targetType", pr.target_id as "targetId",
        pr.photo_public_id as "photoPublicId", pr.photo_version::float8 as "photoVersion",
        pr.prompt_id as "promptId", pr.prompt_answer as "promptAnswer"
        from pull_requests pr join profiles p on p.user_id = pr.sender_user_id join users u on u.id = p.user_id
        where pr.recipient_user_id = ${viewerId}::uuid and pr.status = 'PENDING' and ${publicAvailability(viewerId)}
        and pr.created_at <= ${position.ceiling}::timestamptz
        ${position.at === undefined ? sql`` : sql`and (pr.created_at, pr.id) < (${position.at}::timestamptz, ${position.id}::uuid)`}
        order by pr.created_at desc, pr.id desc limit ${query.limit + 1}`,
      ),
    listMatches: (viewerId: string, query: InboxQuery, position: PagePosition) =>
      queryRows<MatchRecord>(
        database,
        sql`select ${publicSelection}, m.id as "matchId",
        to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "matchAt"
        from matches m join profiles p on p.user_id = case when m.first_user_id = ${viewerId}::uuid then m.second_user_id else m.first_user_id end
        join users u on u.id = p.user_id
        where (m.first_user_id = ${viewerId}::uuid or m.second_user_id = ${viewerId}::uuid) and m.unmatched_at is null and ${publicAvailability(viewerId)}
        and m.created_at <= ${position.ceiling}::timestamptz
        ${position.at === undefined ? sql`` : sql`and (m.created_at, m.id) < (${position.at}::timestamptz, ${position.id}::uuid)`}
        order by m.created_at desc, m.id desc limit ${query.limit + 1}`,
      ),
    send: (
      viewerId: string,
      { recipientUserId, targetType, targetId, comment }: SendPullRequest,
    ): Promise<PullRequestReceipt> =>
      database.transaction(async (transaction) => {
        await lockPair(transaction, viewerId, recipientUserId);
        await requirePublicPair(transaction, viewerId, recipientUserId);
        const [existing] = await transaction
          .select()
          .from(pullRequests)
          .where(
            and(
              eq(pullRequests.senderUserId, viewerId),
              eq(pullRequests.recipientUserId, recipientUserId),
            ),
          )
          .limit(1);
        if (existing !== undefined) {
          if (
            existing.targetId !== targetId ||
            existing.targetType !== targetType ||
            existing.comment !== comment
          )
            throw conflict('You already sent this member a pull request.');
          return receipt(transaction, existing);
        }
        // Revalidate server-owned eligibility at mutation time, including reciprocal preferences.
        const eligible = await queryRows(
          transaction,
          sql`select 1 from profiles p join users u on u.id = p.user_id
          join profiles viewer on viewer.user_id = ${viewerId}::uuid where p.user_id = ${recipientUserId}::uuid
          and ${discoveryEligibility(viewerId, { limit: 1, minAge: 18, maxAge: 99, radiusKm: 200 })}`,
        );
        if (eligible.length === 0) throw notFound('This profile is no longer available.');
        const [daily] = await queryRows<{ count: number }>(
          transaction,
          sql`select count(*)::integer as count from pull_requests where sender_user_id = ${viewerId}::uuid and created_at > now() - interval '24 hours'`,
        );
        if ((daily?.count ?? 0) >= 30)
          throw rateLimited('You have reached today’s pull request limit. Try again tomorrow.');
        const [photo] =
          targetType === 'PHOTO'
            ? await transaction
                .select()
                .from(profilePhotos)
                .where(
                  and(eq(profilePhotos.id, targetId), eq(profilePhotos.userId, recipientUserId)),
                )
                .limit(1)
            : [];
        const [prompt] =
          targetType === 'PROMPT'
            ? await transaction
                .select()
                .from(profilePromptAnswers)
                .where(
                  and(
                    eq(profilePromptAnswers.id, targetId),
                    eq(profilePromptAnswers.userId, recipientUserId),
                  ),
                )
                .limit(1)
            : [];
        if (photo === undefined && prompt === undefined)
          throw notFound('That photo or prompt changed. Refresh this profile.');
        const created = await transaction
          .insert(pullRequests)
          .values({
            senderUserId: viewerId,
            recipientUserId,
            targetType,
            targetId,
            comment,
            photoPublicId: photo?.providerPublicId ?? null,
            photoVersion: photo?.providerVersion ?? null,
            promptId: prompt?.promptId ?? null,
            promptAnswer: prompt?.answer ?? null,
          })
          .returning();
        return receipt(transaction, requireRow(created, 'Pull request persistence failed.'));
      }),
    respond: (
      viewerId: string,
      requestId: string,
      decision: 'MERGED' | 'DECLINED',
    ): Promise<PullRequestReceipt> =>
      database.transaction(async (transaction) => {
        const [initial] = await transaction
          .select()
          .from(pullRequests)
          .where(and(eq(pullRequests.id, requestId), eq(pullRequests.recipientUserId, viewerId)))
          .limit(1);
        if (initial === undefined) throw notFound('This pull request is unavailable.');
        await lockPair(transaction, viewerId, initial.senderUserId);
        await requirePublicPair(transaction, viewerId, initial.senderUserId);
        const [record] = await transaction
          .select()
          .from(pullRequests)
          .where(eq(pullRequests.id, requestId))
          .for('update');
        if (record === undefined) throw notFound('This pull request is unavailable.');
        if (record.status !== 'PENDING') {
          if (record.status !== decision)
            throw conflict('This pull request has already been reviewed.');
          return receipt(transaction, record);
        }
        if (decision === 'MERGED') {
          const [first, second] = [viewerId, record.senderUserId].sort();
          await transaction
            .insert(matches)
            .values({ firstUserId: first!, secondUserId: second! })
            .onConflictDoNothing();
          // Resolve any reverse request as part of the same accepted connection.
          await transaction
            .update(pullRequests)
            .set({ status: 'MERGED', respondedAt: sql`now()` })
            .where(
              and(
                eq(pullRequests.senderUserId, viewerId),
                eq(pullRequests.recipientUserId, record.senderUserId),
                eq(pullRequests.status, 'PENDING'),
              ),
            );
        }
        await transaction
          .update(pullRequests)
          .set({ status: decision, respondedAt: sql`now()` })
          .where(eq(pullRequests.id, requestId));
        return receipt(transaction, { ...record, status: decision });
      }),
    pass: (viewerId: string, otherId: string) =>
      database.transaction(async (transaction) => {
        await lockPair(transaction, viewerId, otherId);
        await requirePublicPair(transaction, viewerId, otherId);
        await transaction
          .insert(profilePasses)
          .values({ userId: viewerId, passedUserId: otherId })
          .onConflictDoNothing();
      }),
    block: (viewerId: string, otherId: string) =>
      database.transaction(async (transaction) => {
        await lockPair(transaction, viewerId, otherId);
        await insertBlock(transaction, viewerId, otherId);
      }),
    report: (viewerId: string, { userId, reason, details }: ReportProfile) =>
      database.transaction(async (transaction) => {
        await lockPair(transaction, viewerId, userId);
        const [existing] = await transaction
          .select()
          .from(profileReports)
          .where(
            and(
              eq(profileReports.reporterUserId, viewerId),
              eq(profileReports.reportedUserId, userId),
            ),
          )
          .limit(1);
        if (existing !== undefined && (existing.reason !== reason || existing.details !== details))
          throw conflict('You have already reported this member.');
        await transaction
          .insert(profileReports)
          .values({ reporterUserId: viewerId, reportedUserId: userId, reason, details })
          .onConflictDoNothing();
        await insertBlock(transaction, viewerId, userId);
      }),
  };
}

export type DiscoveryRepository = ReturnType<typeof createDiscoveryRepository>;
