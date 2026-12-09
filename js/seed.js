// Vorinstallierte Standardübungen. Feste IDs, damit sie später geräteübergreifend
// synchronisiert werden können, ohne doppelt aufzutauchen.
import * as db from './db.js';
import { newExercise } from './models.js';

export const BUILTIN_EXERCISES = [
  {
    id: 'builtin-squat',
    name: 'Kniebeugen',
    muscleGroup: 'Beine',
    equipment: 'Körpergewicht',
    trackingType: 'reps',
    poseRuleId: 'squat',
    description:
      'Füße etwa schulterbreit, Zehen leicht nach außen. Hüfte nach hinten-unten absenken, bis die Oberschenkel mindestens parallel zum Boden sind, dann kraftvoll aufrichten.',
    notes: 'Knie zeigen in Richtung Zehen, Fersen bleiben am Boden, Brust aufrecht.',
  },
  {
    id: 'builtin-pushup',
    name: 'Liegestütze',
    muscleGroup: 'Brust',
    equipment: 'Körpergewicht',
    trackingType: 'reps',
    poseRuleId: 'pushup',
    description:
      'Hände etwas breiter als schulterbreit, Körper bildet eine gerade Linie von Kopf bis Fersen. Brust kontrolliert Richtung Boden senken und wieder hochdrücken.',
    notes: 'Bauch und Gesäß anspannen, Ellbogen etwa 45° vom Körper.',
  },
  {
    id: 'builtin-curl',
    name: 'Bizeps-Curls',
    muscleGroup: 'Bizeps',
    equipment: 'Kurzhanteln',
    trackingType: 'weight_reps',
    poseRuleId: 'curl',
    description:
      'Aufrecht stehen, Hanteln mit gestreckten Armen neben dem Körper. Unterarme beugen, bis die Hanteln auf Schulterhöhe sind, langsam wieder senken.',
    notes: 'Oberarme bleiben am Körper, kein Schwung aus dem Rücken.',
  },
  {
    id: 'builtin-lunge',
    name: 'Ausfallschritte',
    muscleGroup: 'Beine',
    equipment: 'Körpergewicht',
    trackingType: 'reps',
    poseRuleId: 'lunge',
    description:
      'Großen Schritt nach vorne, hinteres Knie Richtung Boden senken, bis beide Knie etwa 90° gebeugt sind. Zurückdrücken und Seite wechseln.',
    notes: 'Vorderes Knie über dem Fußgelenk, Oberkörper aufrecht.',
  },
  {
    id: 'builtin-press',
    name: 'Schulterdrücken',
    muscleGroup: 'Schultern',
    equipment: 'Kurzhanteln',
    trackingType: 'weight_reps',
    poseRuleId: 'press',
    description:
      'Hanteln auf Schulterhöhe, Handflächen nach vorne. Über den Kopf drücken, bis die Arme fast gestreckt sind, kontrolliert zurück.',
    notes: 'Kein Hohlkreuz – Bauch anspannen, Rippen unten lassen.',
  },
  {
    id: 'builtin-situp',
    name: 'Sit-ups',
    muscleGroup: 'Bauch',
    equipment: 'Körpergewicht',
    trackingType: 'reps',
    poseRuleId: 'situp',
    description:
      'Rückenlage, Beine angewinkelt, Füße am Boden. Oberkörper aus der Bauchmuskulatur aufrichten, bis er etwa senkrecht ist, langsam ablegen.',
    notes: 'Nicht am Nacken ziehen, Hände an die Schläfen oder vor der Brust.',
  },
  {
    id: 'builtin-jumpingjack',
    name: 'Hampelmänner',
    muscleGroup: 'Ganzkörper',
    equipment: 'Körpergewicht',
    trackingType: 'reps',
    poseRuleId: 'jumpingjack',
    description:
      'Aus dem Stand in eine Grätsche springen und dabei die Arme über den Kopf führen, zurück in die Ausgangsposition springen.',
    notes: 'Locker auf den Fußballen landen.',
  },
];

/** Legt Standardübungen beim ersten Start an. */
export async function seedIfNeeded() {
  if (await db.getSetting('seeded', false)) return;
  for (const ex of BUILTIN_EXERCISES) {
    const existing = await db.get('exercises', ex.id);
    if (!existing) await db.put('exercises', newExercise({ ...ex, builtIn: true }));
  }
  await db.setSetting('seeded', true);
}

/** Stellt gelöschte oder fehlende Standardübungen wieder her. Gibt die Anzahl zurück. */
export async function restoreBuiltins() {
  let n = 0;
  for (const ex of BUILTIN_EXERCISES) {
    const existing = await db.get('exercises', ex.id);
    if (!existing) {
      await db.put('exercises', newExercise({ ...ex, builtIn: true }));
      n++;
    } else if (existing.deletedAt) {
      await db.put('exercises', { ...existing, deletedAt: null });
      n++;
    }
  }
  return n;
}
