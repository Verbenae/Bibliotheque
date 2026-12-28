const $ = id => document.getElementById(id);
let base;
const ouvrir = indexedDB.open('biblio', 1);
ouvrir.onupgradeneeded = () => ouvrir.result.createObjectStore('livres', {keyPath: 'id'});
ouvrir.onsuccess = () => { base = ouvrir.result; afficher(); };
ouvrir.onerror = () => etat('Base locale inaccessible (navigation privée ?).');
const magasin = mode => base.transaction('livres', mode).objectStore('livres');
const attendre = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const tous = () => attendre(magasin('readonly').getAll());
const etat = t => $('etat').textContent = t;

function carte(l, texteBouton, action) {
  const d = document.createElement('div'); d.className = 'livre';
  if (l.couverture) { const i = new Image(); i.src = l.couverture; i.alt = ''; i.onerror = () => i.remove(); d.append(i); }
  const info = document.createElement('div');
  for (const [tag, t] of [['b', l.titre], ['small', l.auteurs], ['small', [l.editeur, l.annee].filter(Boolean).join(', ')], ['small', l.isbn]])
    if (t) { const e = document.createElement(tag); e.textContent = t; info.append(e); }
  const b = document.createElement('button'); b.textContent = texteBouton; b.onclick = () => action(b);
  d.append(info, b); return d;
}
async function afficher() {
  const q = normaliser($('filtre').value);
  const livres = (await tous()).sort((a, b) => a.titre.localeCompare(b.titre, 'fr', {numeric: true}));
  const vus = livres.filter(l => normaliser([l.titre, l.auteurs, l.editeur, l.isbn].join(' ')).includes(q));
  $('total').textContent = `${vus.length} sur ${livres.length} ouvrage(s)`;
  $('liste').replaceChildren(...vus.map(l => carte(l, 'Retirer', async b => {
    if (b.textContent === 'Retirer') { b.textContent = 'Confirmer'; return; }
    await attendre(magasin('readwrite').delete(l.id)); afficher();
  })));
}
const normaliser = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

async function ajouter(l, b) {
  const deja = (await tous()).some(x => l.isbn ? x.isbn === l.isbn : x.titre === l.titre && x.auteurs === l.auteurs);
  if (deja) { b.textContent = 'Déjà là'; return; }
  await attendre(magasin('readwrite').put({...l, id: l.id || crypto.randomUUID()}));
  b.textContent = 'Ajouté'; navigator.storage?.persist?.(); afficher();
}

async function bnf({titre, auteur, editeur, isbn}) {
  const c = v => v.replace(/"/g, ' ');
  const q = isbn ? `bib.isbn adj "${isbn}"` : [['title', titre], ['author', auteur], ['publisher', editeur]]
    .filter(x => x[1]).map(([k, v]) => `bib.${k} all "${c(v)}"`).join(' and ');
  const r = await fetch('https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=dublincore&maximumRecords=20&query=' + encodeURIComponent(q));
  if (!r.ok) throw new Error(r.status);
  const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
  return [...xml.getElementsByTagNameNS('*', 'recordData')].map(n => {
    const v = k => [...n.getElementsByTagNameNS('*', k)].map(e => e.textContent);
    const ark = v('identifier').join(' ').match(/ark:\/12148\/\w+/)?.[0];
    return {
      titre: (v('title')[0] || 'Sans titre').split(' / ')[0],
      auteurs: v('creator').map(a => a.split('. ')[0].replace(/\s*\(.*?\)/, '')).join(' ; '),
      editeur: v('publisher')[0] || '', annee: v('date')[0] || '',
      isbn: isbn || v('identifier').join(' ').match(/ISBN\s*([\d-]{10,17})/)?.[1].replace(/-/g, '') || '',
      couverture: ark ? `https://catalogue.bnf.fr/couverture?appName=NE&idArk=${ark}&couverture=1` : ''
    };
  });
}
async function google({titre, auteur, editeur, isbn}) {
  const q = isbn ? 'isbn:' + isbn : [['intitle', titre], ['inauthor', auteur], ['inpublisher', editeur]]
    .filter(x => x[1]).map(([k, v]) => `${k}:"${v}"`).join(' ');
  const r = await fetch('https://www.googleapis.com/books/v1/volumes?maxResults=20&q=' + encodeURIComponent(q));
  if (!r.ok) throw new Error(r.status);
  return ((await r.json()).items || []).map(({volumeInfo: v}) => ({
    titre: v.title || 'Sans titre', auteurs: (v.authors || []).join(' ; '), editeur: v.publisher || '',
    annee: (v.publishedDate || '').slice(0, 4), isbn: isbn || v.industryIdentifiers?.find(i => i.type === 'ISBN_13')?.identifier || '',
    couverture: v.imageLinks?.thumbnail?.replace('http:', 'https:') || ''
  }));
}
async function chercher(c) {
  if (!Object.values(c).some(Boolean)) return etat('Saisissez au moins un critère.');
  etat('Recherche…'); $('resultats').replaceChildren();
  let res = [], source = '', pannes = [];
  for (const [nom, f] of [['BnF', bnf], ['Google Books', google]]) {
    try { res = await f(c); source = nom; if (res.length) break; } catch (e) { pannes.push(nom); }
  }
  etat((res.length ? `${res.length} résultat(s), source ${source}.` : 'Aucun résultat.') + (pannes.length ? ` Injoignable : ${pannes.join(', ')}.` : ''));
  $('resultats').replaceChildren(...res.map(l => carte(l, 'Ajouter', b => ajouter(l, b))));
}
const champs = () => Object.fromEntries(['titre', 'auteur', 'editeur', 'isbn'].map(k => [k, $(k).value.trim()]));
$('chercher').onclick = () => { const c = champs(); c.isbn = c.isbn.replace(/[^\dXx]/g, ''); chercher(c); };
$('manuel').onclick = () => {
  const c = champs(); if (!c.titre) return etat('Indiquez au moins le titre.');
  const l = {titre: c.titre, auteurs: c.auteur, editeur: c.editeur, isbn: c.isbn};
  $('resultats').replaceChildren(carte(l, 'Ajouter', b => ajouter(l, b)));
};
$('filtre').oninput = () => base && afficher();

let lecteur;
function arreter() { lecteur?.reset(); $('video').hidden = $('stop').hidden = true; }
$('stop').onclick = arreter;
$('scan').onclick = async () => {
  arreter(); $('video').hidden = $('stop').hidden = false; etat('Visez le code-barres.');
  try {
    lecteur = new ZXing.BrowserMultiFormatReader();
    await lecteur.decodeFromConstraints({video: {facingMode: 'environment'}}, $('video'), r => {
      const code = r?.getText();
      if (!/^97[89]\d{10}$/.test(code || '')) return;
      arreter(); chercher({isbn: code});
    });
  } catch (e) { arreter(); etat('Caméra indisponible : ' + e.message); }
};

$('exporter').onclick = async () => {
  const f = new File([JSON.stringify(await tous(), null, 1)], 'bibliotheque.json', {type: 'application/json'});
  if (navigator.canShare?.({files: [f]})) return navigator.share({files: [f]}).catch(() => {});
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
};
$('importer').onchange = async e => {
  try {
    const livres = JSON.parse(await e.target.files[0].text()).filter(l => l.id && l.titre);
    const m = magasin('readwrite'); livres.forEach(l => m.put(l));
    m.transaction.oncomplete = () => { etat(`${livres.length} ouvrage(s) restauré(s).`); afficher(); };
  } catch { etat('Ce fichier n’est pas une sauvegarde valide.'); }
};
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
