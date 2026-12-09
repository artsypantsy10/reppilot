// Einstellungen, Backup (JSON-Export/-Import), Infos.
import { h, icon, pageHead, toast, confirmDialog, cls } from '../ui.js';
import * as db from '../db.js';
import { restoreBuiltins } from '../seed.js';
import { applyTheme } from '../theme.js';
import { APP_VERSION } from '../version.js';
import { getTrainingSettings, setTrainingSetting } from '../training.js';
import { trainingCsv, bodyCsv } from '../csv.js';
import { rebuildRecords } from '../stats.js';
import { unlockAudio, endSignal, speak, wakeLockSupported } from '../device.js';

async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export async function moreView() {
  const theme = await db.getSetting('theme', 'dark');
  const ts = await getTrainingSettings();

  function toggle(key, label, hint) {
    const input = h('input', {
      type: 'checkbox', class: 'switch', checked: ts[key],
      onchange: async (e) => { ts[key] = e.target.checked; await setTrainingSetting(key, e.target.checked); },
    });
    return h('label', { class: 'switch-row' }, h('span', { class: 'switch-text' }, label, hint ? h('small', null, hint) : null), input);
  }
  const trainingCard = h('section', { class: 'card settings' },
    h('h2', null, 'Training'),
    toggle('sound', 'Ton am Pausenende'),
    toggle('countdown', 'Countdown-Pieptöne (3, 2, 1)'),
    toggle('speech', 'Sprachansagen', 'Nächste Übung und Hinweise wie „Tiefer gehen“'),
    toggle('keepAwake', 'Bildschirm anlassen', wakeLockSupported() ? 'Während des Trainings sperrt das iPhone nicht.' : 'Wird von diesem Browser nicht unterstützt.'),
    h('button', { class: 'btn btn-secondary btn-block', onclick: () => { unlockAudio({ speech: true }); endSignal(); if (ts.speech) setTimeout(() => speak('Weiter geht\'s.'), 900); } }, icon('volume'), 'Ton testen'),
    h('p', { class: 'muted small' }, 'Kein Ton? Stumm-Schalter am iPhone prüfen – er schaltet Töne von Web-Apps ab.')
  );

  const qualitySeg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Erkennungsgenauigkeit' });
  function renderQuality() {
    qualitySeg.replaceChildren(...[['lite', 'Schnell'], ['full', 'Genauer']].map(([v, l]) =>
      h('button', { class: cls('seg', ts.modelQuality === v && 'active'), role: 'radio', 'aria-checked': String(ts.modelQuality === v),
        onclick: async () => { ts.modelQuality = v; await setTrainingSetting('modelQuality', v); renderQuality(); } }, l)));
  }
  renderQuality();
  const cameraCard = h('section', { class: 'card settings' },
    h('h2', null, 'Kamera-Zählung'),
    toggle('countAloud', 'Wiederholungen ansagen', '„1“, „2“, … und „Ziel erreicht“'),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Erkennung'), qualitySeg,
      h('span', { class: 'field-hint' }, '„Schnell“ spart Akku und reicht meist. „Genauer“ hilft bei schwierigen Winkeln, braucht aber mehr Leistung und lädt einmalig ca. 9 MB.')),
    h('p', { class: 'muted small' }, 'Die Kamerabilder werden nur live auf diesem Gerät ausgewertet und weder gespeichert noch hochgeladen. Einmalig geladen werden nur Programmcode und Erkennungsmodell.')
  );

  const themeSeg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Darstellung' });
  function renderTheme(current) {
    themeSeg.replaceChildren(
      ...[['dark', 'Dunkel'], ['light', 'Hell'], ['system', 'System']].map(([v, label]) =>
        h('button', {
          class: cls('seg', v === current && 'active'), role: 'radio', 'aria-checked': String(v === current),
          onclick: async () => { await db.setSetting('theme', v); applyTheme(v); renderTheme(v); },
        }, label)
      )
    );
  }
  renderTheme(theme);

  async function doExport() {
    try {
      const data = await db.exportAll();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const date = new Date().toISOString().slice(0, 10);
      await shareOrDownload(blob, `RepPilot-Backup-${date}.json`);
    } catch (err) {
      toast(`Export fehlgeschlagen: ${err.message}`);
    }
  }

  const importInput = h('input', {
    type: 'file', accept: 'application/json,.json', hidden: true,
    onchange: async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      try {
        const json = JSON.parse(await f.text());
        if (!(await confirmDialog('Backup importieren?', 'Die Sicherung wird mit deinen Daten zusammengeführt. Bei gleichen Einträgen gewinnt die neuere Version.', { confirm: 'Importieren' }))) return;
        const s = await db.importAll(json);
        await rebuildRecords();
        toast(`Import fertig: ${s.added} neu, ${s.updated} aktualisiert`);
      } catch (err) {
        toast(err instanceof SyntaxError ? 'Die Datei ist kein gültiges JSON.' : err.message);
      }
    },
  });

  async function exportCsv(kind) {
    try {
      const text = kind === 'body' ? await bodyCsv() : await trainingCsv();
      const date = new Date().toISOString().slice(0, 10);
      await shareOrDownload(new Blob([text], { type: 'text/csv;charset=utf-8' }), `RepPilot-${kind === 'body' ? 'Koerperdaten' : 'Training'}-${date}.csv`);
    } catch (err) {
      toast(`Export fehlgeschlagen: ${err.message}`);
    }
  }

  async function doRestore() {
    const n = await restoreBuiltins();
    toast(n ? `${n} Standardübungen wiederhergestellt` : 'Alle Standardübungen sind vorhanden');
  }

  const storageInfo = h('p', { class: 'muted small' });
  (async () => {
    try {
      const persisted = await navigator.storage?.persisted?.();
      const est = await navigator.storage?.estimate?.();
      const mb = est?.usage != null ? (est.usage / 1024 / 1024).toFixed(1).replace('.', ',') : '?';
      storageInfo.textContent = `Belegt: ${mb} MB · ${persisted ? 'Dauerhaft gespeichert' : 'Speicher nicht dauerhaft geschützt – regelmäßig ein Backup machen'}`;
    } catch {
      storageInfo.textContent = '';
    }
  })();

  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

  const el = h(
    'div',
    { class: 'page' },
    pageHead('Mehr'),
    !standalone
      ? h('section', { class: 'card info-card' },
          h('h2', null, icon('info'), 'Als App installieren'),
          h('ol', null,
            h('li', null, 'In Safari unten auf ', h('strong', null, 'Teilen'), ' ', icon('share', 18), ' tippen.'),
            h('li', null, h('strong', null, '„Zum Home-Bildschirm“'), ' wählen.'),
            h('li', null, 'Die App startet dann im Vollbild, funktioniert offline und deine Daten sind besser geschützt.')
          ))
      : null,
    trainingCard,
    cameraCard,
    h('section', { class: 'card settings' }, h('h2', null, 'Darstellung'), themeSeg),
    h(
      'section',
      { class: 'card settings' },
      h('h2', null, 'Daten'),
      h('p', { class: 'muted small' }, 'Alle Daten liegen nur auf diesem Gerät. Ein Backup schützt vor Verlust, z. B. wenn du den Browserverlauf löschst.'),
      h('button', { class: 'btn btn-secondary btn-block', onclick: doExport }, icon('download'), 'Backup exportieren (JSON)'),
      h('button', { class: 'btn btn-secondary btn-block', onclick: () => exportCsv('training') }, icon('download'), 'Trainingsverlauf als CSV'),
      h('button', { class: 'btn btn-secondary btn-block', onclick: () => exportCsv('body') }, icon('download'), 'Körperdaten als CSV'),
      h('p', { class: 'muted small' }, 'CSV öffnet sich direkt in Excel, Numbers oder Google Tabellen (eine Zeile pro Satz). JSON ist die vollständige Sicherung zum Wiederherstellen.'),
      h('button', { class: 'btn btn-secondary btn-block', onclick: () => importInput.click() }, icon('upload'), 'Backup importieren'),
      importInput,
      h('button', { class: 'btn btn-ghost btn-block', onclick: doRestore }, icon('repeat'), 'Standardübungen wiederherstellen'),
      storageInfo
    ),
    h('section', { class: 'card settings' }, h('h2', null, 'Über'), h('p', { class: 'muted small' }, `RepPilot ${APP_VERSION} · Alle Daten und später auch die Kamerabilder bleiben ausschließlich auf deinem Gerät.`))
  );
  return { el, tab: 'more', title: 'Mehr' };
}
