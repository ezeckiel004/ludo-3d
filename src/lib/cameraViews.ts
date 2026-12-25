/**
 * Vues de caméra personnelles : chaque joueur règle sa caméra et la retrouve
 * à son tour comme au prochain lancement du jeu.
 * Les positions sont gardées dans le repère du plateau du joueur (avant rotation),
 * pour que la vue d'une couleur reste la même quand le plateau pivote.
 */
export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

const STORAGE_KEY = 'ludo3d-views-v1';

type PoseStore = Record<string, CameraPose>;

function isPoint(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

function isPose(value: unknown): value is CameraPose {
  if (!value || typeof value !== 'object') return false;
  const pose = value as Partial<CameraPose>;
  return isPoint(pose.position) && isPoint(pose.target);
}

function readAll(): PoseStore {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PoseStore) : {};
  } catch {
    return {};
  }
}

function writeAll(store: PoseStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Stockage plein ou bloqué : la vue reste active pour la partie en cours.
  }
}

/** Rotation autour de l'axe vertical (sens de three.js). */
function rotatePoint(point: [number, number, number], angle: number): [number, number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [point[0] * c + point[2] * s, point[1], -point[0] * s + point[2] * c];
}

export function rotatePoseY(pose: CameraPose, angle: number): CameraPose {
  return {
    position: rotatePoint(pose.position, angle),
    target: rotatePoint(pose.target, angle),
  };
}

export function loadView(key: string): CameraPose | null {
  const pose = readAll()[key];
  return isPose(pose) ? pose : null;
}

export function saveView(key: string, pose: CameraPose): void {
  if (!isPose(pose)) return;
  const store = readAll();
  store[key] = pose;
  writeAll(store);
}

export function clearView(key: string): void {
  const store = readAll();
  if (!(key in store)) return;
  delete store[key];
  writeAll(store);
}
