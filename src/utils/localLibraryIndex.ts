import type { LocalLibraryAssignment, LocalLibraryEntity, LocalLibraryEntityKind } from '../types/localLibrary';

// src/utils/localLibraryIndex.ts
// Builds reusable alias and assignment indexes for resolver and GridView adapters.

export interface LocalLibraryIndex {
  entitiesById: Map<string, LocalLibraryEntity>;
  entityIdsByAlias: Map<string, string[]>;
  assignmentsBySongId: Map<string, LocalLibraryAssignment>;
}

/** 导入批次中新建的实体立即参与后续解析，避免每解析一个名字都重建索引。 */
export const addLocalLibraryEntityToIndex = (index: LocalLibraryIndex, entity: LocalLibraryEntity): void => {
    index.entitiesById.set(entity.id, entity);
    entity.normalizedAliases.forEach(alias => {
        const key = `${entity.kind}:${alias}`;
        const ids = index.entityIdsByAlias.get(key) ?? [];
        ids.push(entity.id);
        index.entityIdsByAlias.set(key, ids);
    });
};

export const buildLocalLibraryIndex = (
  entities: LocalLibraryEntity[],
  assignments: LocalLibraryAssignment[] = [],
): LocalLibraryIndex => {
  const index: LocalLibraryIndex = {
    entitiesById: new Map(),
    entityIdsByAlias: new Map(),
    assignmentsBySongId: new Map(assignments.map(assignment => [assignment.songId, assignment])),
  };
  entities.forEach(entity => addLocalLibraryEntityToIndex(index, entity));
  return index;
};

export const followEntityRedirect = (
  entityId: string,
  entitiesById: Map<string, LocalLibraryEntity>,
): string | undefined => {
  let current = entitiesById.get(entityId);
  const visited = new Set<string>();
  while (current?.mergedInto && !visited.has(current.id)) {
    visited.add(current.id);
    current = entitiesById.get(current.mergedInto);
  }
  return current?.id;
};

export const getActiveEntities = (
  entities: LocalLibraryEntity[],
  kind?: LocalLibraryEntityKind,
) => entities.filter(entity => !entity.mergedInto && (!kind || entity.kind === kind));

