// Todo lo que tiene que ver con entender lo que escribe o dice la gente.

export function sinTildes(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function mayuscula(s) {
  s = String(s ?? '').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

// ---------- Números ----------

export function miles(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** $1.552 */
export function pesos(n) {
  return `$${miles(n)}`;
}

/** Valor aproximado como en el PDF: "$1,2 millones" o "$121.000". */
export function pesosAprox(n) {
  if (n >= 1_000_000) {
    const m = (Math.round(n / 100_000) / 10).toFixed(1).replace('.', ',').replace(/,0$/, '');
    return `$${m} ${m === '1' ? 'millón' : 'millones'}`;
  }
  if (n >= 10_000) return pesos(Math.round(n / 1000) * 1000);
  return pesos(Math.round(n / 100) * 100);
}

/** 8 -> "8", 4.5 -> "4,5" */
export function kg(n) {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : String(r).replace('.', ',');
}

const NUMEROS = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8,
  nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16,
  diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21,
  veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27,
  veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200,
};

const nucleo = (w) => sinTildes(w).replace(/[^a-z0-9]/g, '');

/** "treinta y dos kilos" -> "32 kilos", "ocho y medio" -> "8.5" (para notas de voz). */
export function palabrasANumeros(texto) {
  const t = texto.split(/\s+/).filter(Boolean);
  const salida = [];
  let i = 0;
  while (i < t.length) {
    const w = nucleo(t[i]);
    if (w in NUMEROS) {
      let total = NUMEROS[w];
      let j = i + 1;
      while (j < t.length) {
        const a = nucleo(t[j]);
        const b = j + 1 < t.length ? nucleo(t[j + 1]) : '';
        if (a === 'y' && b in NUMEROS && NUMEROS[b] < 10 && total >= 20 && total % 10 === 0) { total += NUMEROS[b]; j += 2; continue; }
        if (a === 'y' && (b === 'medio' || b === 'media')) { total += 0.5; j += 2; continue; }
        if (total >= 100 && a in NUMEROS && NUMEROS[a] < 100) { total += NUMEROS[a]; j++; continue; }
        break;
      }
      salida.push(String(total));
      i = j;
    } else {
      salida.push(t[i]);
      i++;
    }
  }
  return salida.join(' ');
}

// ---------- Canastas: "naranja 8" ----------

const RELLENO = new Set(['de', 'del', 'la', 'el', 'las', 'los', 'una', 'un', 'canasta', 'canastas', 'son', 'hay', 'kilos', 'kilo', 'kg', 'kgs', 'k', 'con', 'y', 'mas', 'más']);

/**
 * Entiende "naranja 8", "Naranja, 8 kilos", "8 kg de naranja", "Naranja, ocho." (nota de voz),
 * "limón tahití 4,5" y, opcional, un precio: "tomate 5 $3000".
 * Devuelve { producto, clave, kg, precio } o null.
 */
export function leerCanasta(texto) {
  if (!texto) return null;
  let s = ` ${String(texto).toLowerCase()} `.replace(/[¡!¿?"“”()*_]/g, ' ');

  // Precio opcional, solo si viene con $ o con la palabra "pesos".
  let precio = null;
  const conSigno = s.match(/\$\s*(\d[\d.]*)/);
  const conPalabra = s.match(/(\d[\d.]*)\s*(mil\s+)?pesos/);
  if (conSigno) {
    precio = parseInt(conSigno[1].replace(/\./g, ''), 10);
    s = s.replace(conSigno[0], ' ');
  } else if (conPalabra) {
    precio = parseInt(conPalabra[1].replace(/\./g, ''), 10) * (conPalabra[2] ? 1000 : 1);
    s = s.replace(conPalabra[0], ' ');
  }

  s = palabrasANumeros(s);
  s = s.replace(/(\d)\s*y\s*medi[oa]\b/g, '$1.5');

  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(?:kilos?|kgs?|k)?\b\.?\s*(?:de\s+)?/);
  if (!m) return null;
  const kilos = parseFloat(m[1].replace(',', '.'));
  if (!Number.isFinite(kilos)) return null;
  s = s.replace(m[0], ' ');

  const palabras = s
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''))
    .filter(Boolean);
  while (palabras.length && RELLENO.has(sinTildes(palabras[0]))) palabras.shift();
  while (palabras.length && RELLENO.has(sinTildes(palabras[palabras.length - 1]))) palabras.pop();
  const producto = palabras.join(' ').trim();
  if (!producto || producto.length > 40) return null;

  return { producto: mayuscula(producto), clave: claveProducto(producto), kg: kilos, precio };
}

/** "Limones" -> "limon", "Tomates de árbol" -> "tomate de arbol" (para sumar por producto). */
export function claveProducto(producto) {
  return sinTildes(producto)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      if (w.length > 4 && w.endsWith('ones')) return w.slice(0, -2);
      if (w.length > 3 && w.endsWith('s') && w !== 'mas') return w.slice(0, -1);
      return w;
    })
    .join(' ');
}

// ---------- Códigos de canasta: "QAP 3" ----------

/** "QAP 3", "qap3", "MegaFruver #3", "canasta QAP-3" -> { codigo: 'qap', num: 3 } */
export function leerCodigo(texto) {
  const n = sinTildes(String(texto ?? '').toLowerCase())
    .replace(/canasta|n[°º]|#/g, ' ')
    .replace(/[^a-z0-9]/g, '');
  const m = n.match(/^([a-z]{2,15})(\d{1,3})$/);
  return m ? { codigo: m[1], num: parseInt(m[2], 10) } : null;
}

export function normalizarCodigo(c) {
  return sinTildes(String(c ?? '').toLowerCase()).replace(/[^a-z]/g, '');
}

const NO_CODIGO = new Set(['tienda', 'la', 'el', 'los', 'las', 'de', 'del', 'y', 'mi', 'su']);

/** "Aliado Super Inter QAP" -> "QAP", "Mega Fruver Regalón" -> "MegaFruver", "Tienda Chatis" -> "Chatis" */
export function sugerirCodigo(nombre) {
  const palabras = String(nombre ?? '')
    .split(/\s+/)
    .map((w) => sinTildes(w).replace(/[^A-Za-z]/g, ''))
    .filter(Boolean);
  const sigla = palabras.find((w) => w.length >= 2 && w.length <= 5 && w === w.toUpperCase());
  if (sigla) return sigla;
  const utiles = palabras.filter((w) => !NO_CODIGO.has(w.toLowerCase()));
  const base = (utiles.length ? utiles : palabras)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join('');
  return (base || 'Fruver').slice(0, 12);
}

// ---------- Otras respuestas ----------

export function esListo(texto) {
  return /^(listo|lista|listos|ya|termine|terminamos|eso es todo|publicar|publica)[.!\s]*$/i.test(sinTildes(String(texto ?? '').trim()));
}

/** "martes, jueves y sábado" -> [2, 4, 6] */
export function leerDias(texto) {
  const t = sinTildes(String(texto ?? '').toLowerCase());
  const mapa = [
    [0, /\bdom/], [1, /\blun/], [2, /\bmar(?!z)/], [3, /\bmie/], [4, /\bjue/], [5, /\bvie/], [6, /\bsab/],
  ];
  if (/todos los dias|diario|todos/.test(t)) return [0, 1, 2, 3, 4, 5, 6];
  return mapa.filter(([, r]) => r.test(t)).map(([d]) => d);
}

export function unirLista(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}
