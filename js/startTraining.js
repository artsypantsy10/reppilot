// Training starten (aus Plan, Workout-Liste oder Workout-Editor).
import * as db from './db.js';
import { choose, toast } from './ui.js';
import { navigate } from './router.js';
import { createSession, findActiveSession } from './training.js';

export async function startTraining(workoutId, plan = null) {
  const active = await findActiveSession();
  if (active) {
    const r = await choose('Es läuft schon ein Training', `„${active.workoutName}“ ist noch nicht beendet.`, [
      { label: 'Laufendes Training fortsetzen', value: 'resume', primary: true },
      { label: 'Verwerfen und neu starten', value: 'discard', danger: true },
    ]);
    if (r === 'resume') return navigate(`/train/${active.id}`);
    if (r !== 'discard') return;
    await db.softDelete('sessions', active.id);
  }
  const w = await db.get('workouts', workoutId);
  if (!w || w.deletedAt) return toast('Workout nicht gefunden');
  const exMap = new Map((await db.getAll('exercises', { includeDeleted: true })).map((e) => [e.id, e]));
  const session = createSession(w, exMap, plan);
  if (!session.items.length) return toast('Dieses Workout hat noch keine Übungen');
  // Zuletzt gewählte Zählweise (manuell/Kamera) pro Übung übernehmen
  const prefs = (await db.getSetting('cameraPrefs', {})) || {};
  for (const it of session.items) if (prefs[it.exerciseId] === 'camera') it.mode = 'camera';
  await db.put('sessions', session);
  navigate(`/train/${session.id}`);
}
