// backend/src/warehouses/warehouses.seed-data.ts

/** Log Fred's operating warehouses. Reference data shared by both seeds. */
export const WAREHOUSES_SEED = [
  { code: 'CHILE-1', name: 'Chile 1' },
  { code: 'CHILE-2', name: 'Chile 2' },
  { code: 'MURGUINDO', name: 'Murguindo' },
  { code: 'ARMENIA', name: 'Armenia' },
  { code: 'MOLINEDO', name: 'Molinedo' },
] as const;
