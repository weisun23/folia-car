import type { LocalLibraryEntity, LocalLibraryEntityKind } from '../types/localLibrary';
import { buildLocalLibraryIndex, followEntityRedirect, type LocalLibraryIndex } from './localLibraryIndex';
import { cleanLocalLibraryName, normalizeLocalLibraryName } from './localLibraryNames';

// src/utils/localLibraryResolver.ts
// Resolves names to stable entities while surfacing ambiguity instead of merging uncertain identities.

export interface ResolveLocalLibraryEntityOptions {
  entities: LocalLibraryEntity[];
  /** 批量导入可复用已预取的别名、候选实体及合并链。 */
  index?: LocalLibraryIndex;
  kind: LocalLibraryEntityKind;
  name: string;
  currentEntityId?: string;
  preferredEntityIds?: string[];
  now?: number;
  createId?: () => string;
}

export interface ResolvedLocalLibraryEntity {
  entity: LocalLibraryEntity;
  created: boolean;
}

const defaultCreateId = () => (
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `local-entity-${Date.now()}-${Math.random().toString(36).slice(2)}`
);

/** 优先采用唯一别名，其次按归属上下文消歧，仍无法区分时创建待复核实体。 */
export const resolveLocalLibraryEntity = ({
  entities,
  index: preparedIndex,
  kind,
  name,
  currentEntityId,
  preferredEntityIds = [],
  now = Date.now(),
  createId = defaultCreateId,
}: ResolveLocalLibraryEntityOptions): ResolvedLocalLibraryEntity | null => {
  const displayName = cleanLocalLibraryName(name);
  if (!displayName) return null;
  const normalizedName = normalizeLocalLibraryName(displayName);
  const index = preparedIndex ?? buildLocalLibraryIndex(entities);
  const candidateIds = (index.entityIdsByAlias.get(`${kind}:${normalizedName}`) || [])
    .map(id => followEntityRedirect(id, index.entitiesById))
    .filter((id): id is string => Boolean(id));
  const uniqueCandidateIds = new Set(candidateIds);
  // 只有重名才需要遍历专辑成员，避免同一张大合辑每添加一首都重新展开整份名单。
  const resolvedId = uniqueCandidateIds.size > 1
    ? [currentEntityId, ...preferredEntityIds]
        .map(id => id && followEntityRedirect(id, index.entitiesById))
        .find(id => id && uniqueCandidateIds.has(id))
    : candidateIds[0];
  const resolved = resolvedId ? index.entitiesById.get(resolvedId) : undefined;
  if (resolved) return { entity: resolved, created: false };

  const entity: LocalLibraryEntity = {
    id: createId(),
    kind,
    displayName,
    aliases: [displayName],
    normalizedAliases: [normalizedName],
    needsReview: uniqueCandidateIds.size > 1 || undefined,
    createdAt: now,
    updatedAt: now,
  };
  return { entity, created: true };
};

