// Informes del sábado y de fin de mes, comparación con la factura del mayorista y datos de ejemplo.

import { boton, teclado } from './telegram.js';
import { esc, kg, pesos, pesosAprox, mayuscula, unirLista, leerCanasta, claveProducto } from './texto.js';
import { partes, aTs, inicioDia, claveDia, rango, MESES, DIAS, DIAS_PLURAL, DIAS_CORTOS, DIA } from './tiempo.js';
import { precioKg, PLANES } from './precios.js';
import { leerFactura } from './ia.js';

const REDUCCION = 0.10; // supuesto del documento: 10% menos bajas al comprar mejor

function preciosPropios(b, fruverId) {
  return Object.fromEntries(b.q('SELECT clave, precio FROM precios WHERE fruver_id=?', fruverId).map((r) => [r.clave, r.precio]));
}

/** Suma todo lo que la frutería dio de baja entre dos fechas. */
export function calcular(b, fruverId, desde, hasta) {
  const lotes = b.q(`SELECT * FROM canastas WHERE fruver_id=? AND creada_en>=? AND creada_en<? AND estado<>'anulada'`, fruverId, desde, hasta);
  const propios = preciosPropios(b, fruverId);
  const r = { total: 0, valor: 0, n: lotes.length, demo: false, productos: new Map(), porDia: Array(7).fill(0), fechasPorDia: Array.from({ length: 7 }, () => new Set()), destinos: {} };
  for (const l of lotes) {
    const valor = l.kg * precioKg(l.producto_clave, propios);
    r.total += l.kg;
    r.valor += valor;
    if (l.demo) r.demo = true;
    const p = r.productos.get(l.producto_clave) || { nombre: l.producto, kg: 0, valor: 0, porDia: Array(7).fill(0) };
    const dia = partes(l.creada_en).semana;
    p.kg += l.kg;
    p.valor += valor;
    p.porDia[dia] += l.kg;
    r.productos.set(l.producto_clave, p);
    r.porDia[dia] += l.kg;
    r.fechasPorDia[dia].add(l.dia);
    const destino = l.destino || 'pendiente';
    r.destinos[destino] = (r.destinos[destino] || 0) + l.kg;
  }
  return r;
}

const ETIQUETA_DESTINO = {
  destinatario: 'a destinatarios',
  finca: 'a fincas',
  compost: 'al compost',
  contenedor: 'al contenedor',
  otro: 'a otros destinos',
  pendiente: 'sin destino registrado',
};

function porcentajes(destinos, total) {
  const orden = Object.keys(ETIQUETA_DESTINO).filter((k) => destinos[k] > 0);
  const pct = orden.map((k) => ({ k, v: Math.round((destinos[k] / total) * 100) }));
  const ajuste = 100 - pct.reduce((s, x) => s + x.v, 0);
  if (pct.length && ajuste) pct.reduce((a, x) => (x.v > a.v ? x : a)).v += ajuste;
  return pct.filter((x) => x.v > 0).map((x) => `${x.v}% ${ETIQUETA_DESTINO[x.k]}`);
}

export function textoInforme(b, f, tipo, titulo, desde, hasta) {
  const r = calcular(b, f.id, desde, hasta);
  if (!r.n) return null;
  const productos = [...r.productos.values()].sort((a, b2) => b2.kg - a.kg);
  const top = productos.slice(0, 3).map((p) => p.nombre.toLowerCase());
  const diaFuerte = r.porDia.indexOf(Math.max(...r.porDia));
  const costoMes = PLANES[f.plan] || PLANES.mediana;
  const ahorro = r.valor * REDUCCION;

  let t = `📊 <b>${titulo}</b>\n`;
  t += `Diste de baja <b>${kg(r.total)} kg</b>, que te costaron unos <b>${pesosAprox(r.valor)}</b> al por mayor.\n\n`;
  t += `Lo que más das de baja: <b>${esc(unirLista(top))}</b>, sobre todo los <b>${DIAS_PLURAL[diaFuerte]}</b>.\n\n`;
  if (tipo === 'mes') {
    t += `Si compras mejor y das de baja 10% menos, ahorras unos <b>${pesosAprox(ahorro)} al mes</b>. El bot te cuesta ${pesos(costoMes)}.\n\n`;
  } else {
    t += `Si compras mejor y das de baja 10% menos, ahorras unos <b>${pesosAprox(ahorro)} a la semana</b>. El bot te cuesta ${pesosAprox((costoMes * 12) / 52)} a la semana.\n\n`;
  }
  const pct = porcentajes(r.destinos, r.total);
  if (pct.length) t += `A dónde fue: ${unirLista(pct)}.\n`;
  if (r.destinos.destinatario) t += `<b>${kg(r.destinos.destinatario)} kg</b> llegaron a cocinas, fundaciones y vecinos en vez de la basura.\n`;

  t += '\n<b>Por producto</b>\n';
  t += productos.slice(0, 6).map((p) => `${esc(mayuscula(p.nombre))}: ${kg(p.kg)} kg (${pesos(p.valor)})`).join('\n');
  t += '\n\n<b>Por día</b>\n';
  t += [1, 2, 3, 4, 5, 6, 0].filter((d) => r.porDia[d] > 0).map((d) => `${DIAS_CORTOS[d]} ${kg(r.porDia[d])} kg`).join(' - ');

  // Qué comprar en menor cantidad: el día en que más se pierde cada producto, en promedio.
  const consejos = [];
  for (const p of productos.slice(0, 3)) {
    let mejor = -1;
    let promedio = 0;
    for (let d = 0; d < 7; d++) {
      const veces = r.fechasPorDia[d].size || 1;
      const prom = p.porDia[d] / veces;
      if (prom > promedio) { promedio = prom; mejor = d; }
    }
    if (mejor >= 0 && promedio >= 1) {
      const menos = Math.max(1, Math.round(promedio / 2));
      consejos.push(`- ${esc(mayuscula(p.nombre))} los ${DIAS_PLURAL[mejor]}: das de baja unos ${kg(promedio)} kg; prueba pedir ${kg(menos)} kg menos.`);
    }
  }
  if (consejos.length) t += `\n\n<b>Qué conviene comprar en menor cantidad</b>\n${consejos.join('\n')}`;
  t += '\n\n<i>Valores con precios al por mayor de Cali (SIPSA-DANE). Pon los tuyos con /precio.</i>';
  if (r.demo) t += '\n<i>Incluye datos de ejemplo cargados con /demo (/borrardemo los quita).</i>';
  return t;
}

export async function informePedido(b, uid, miembro, arg) {
  const f = b.fruver(miembro.fruver_id);
  const ahora = b.ahora();
  let t;
  if (/^mes/i.test(arg || '')) {
    const p = partes(ahora);
    const ultimo = partes(ahora + DIA).mes !== p.mes;
    t = textoInforme(b, f, 'mes', `Tu informe de ${MESES[p.mes - 1]}${ultimo ? '' : ' (hasta hoy)'}`, aTs(p.anio, p.mes, 1), ahora + 1);
  } else {
    const desde = inicioDia(ahora) - 6 * DIA;
    t = textoInforme(b, f, 'semana', `Tu informe de la semana (${rango(desde, ahora)})`, desde, ahora + 1);
  }
  if (!t) {
    return b.tg.enviar(uid, 'Aún no tienes canastas registradas en ese periodo. Para ver cómo se ve un informe, carga 4 semanas de ejemplo:', teclado([[boton('🧪 Cargar ejemplo', 'informe:demo')]]));
  }
  const otro = /^mes/i.test(arg || '') ? boton('Ver el de la semana', 'informe:semana') : boton('Ver el del mes', 'informe:mes');
  return b.tg.enviar(uid, t, teclado([[otro]]));
}

/** Se llama cada 5 minutos por frutería. Devuelve cuántos mensajes envió. */
export async function programados(b, f, ahora) {
  const p = partes(ahora);
  const hoy = claveDia(ahora);
  const enviado = (clave) => !!b.uno('SELECT 1 FROM enviados WHERE fruver_id=? AND clave=?', f.id, clave);
  const marcar = (clave) => b.run('INSERT OR IGNORE INTO enviados (fruver_id, clave, en) VALUES (?,?,?)', f.id, clave, ahora);
  const dias = String(f.dias || '').split(',').filter(Boolean).map(Number);
  const duenos = b.q(`SELECT user_id FROM miembros WHERE fruver_id=? ORDER BY rol='dueño' DESC`, f.id);
  const destinoInforme = duenos.filter((_, i) => i === 0).map((d) => d.user_id);
  let n = 0;

  // Día de abastecimiento, 7 a 11 a.m.: recordatorio a todo el equipo.
  if (dias.includes(p.semana) && p.hora >= 7 && p.hora < 11 && !enviado(`R-${hoy}`)) {
    marcar(`R-${hoy}`);
    for (const d of duenos) {
      await b.tg.enviar(d.user_id,
        `☀️ Buenos días. Hoy es día de abastecimiento en <b>${esc(f.nombre)}</b>.\n` +
        'Lo que salga feo de la estantería va a una canasta de Buen Destino: mándame una foto por canasta con el nombre y los kilos (<code>naranja 8</code>) y al final escribe <b>listo</b>.');
      n++;
    }
  }

  // Sábado desde las 6 p.m.: informe de la semana.
  if (p.semana === 6 && p.hora >= 18 && !enviado(`S-${hoy}`)) {
    marcar(`S-${hoy}`);
    const desde = inicioDia(ahora) - 6 * DIA;
    const t = textoInforme(b, f, 'semana', `Tu informe de la semana (${rango(desde, ahora)})`, desde, ahora + 1);
    if (t) for (const uid of destinoInforme) { await b.tg.enviar(uid, t, teclado([[boton('Ver el del mes', 'informe:mes')]])); n++; }
  }

  // Último día del mes desde las 7 p.m.: informe del mes.
  if (partes(ahora + DIA).mes !== p.mes && p.hora >= 19 && !enviado(`M-${p.anio}-${p.mes}`)) {
    marcar(`M-${p.anio}-${p.mes}`);
    const t = textoInforme(b, f, 'mes', `Tu informe de ${MESES[p.mes - 1]}`, aTs(p.anio, p.mes, 1), ahora + 1);
    if (t) for (const uid of destinoInforme) { await b.tg.enviar(uid, t); n++; }
  }
  return n;
}

// ---------- Factura del mayorista ----------

export async function iniciarFactura(b, uid) {
  b.guardarEstado(uid, { tipo: 'factura' });
  return b.tg.enviar(
    uid,
    '🧾 Mándame una foto de la factura del mayorista y te digo qué parte de tu compra terminó de baja en los últimos 7 días.\n\n' +
      'Si prefieres, escríbela: un producto por línea con los kilos comprados, por ejemplo:\n<code>naranja 50\nguayaba 30</code>\n\n/cancelar para salir.',
  );
}

export async function recibirFactura(b, m, est) {
  const uid = m.from.id;
  const miembro = b.miembro(uid);
  if (!miembro) { b.borrarEstado(uid); return false; }
  let items = null;
  let leida = false;
  if (m.photo) {
    await b.tg.llamar('sendChatAction', { chat_id: uid, action: 'typing' });
    const bytes = await b.tg.descargar(m.photo[m.photo.length - 1].file_id);
    const crudos = await leerFactura(b.env, bytes);
    if (!crudos) {
      await b.tg.enviar(uid, 'No pude leer bien la foto. Escríbemela: un producto por línea con los kilos, por ejemplo:\n<code>naranja 50\nguayaba 30</code>');
      return true;
    }
    items = crudos.map((i) => ({ producto: mayuscula(i.producto), clave: claveProducto(i.producto), kg: i.kg }));
    leida = true;
  } else if (m.text) {
    items = m.text.split(/\n|;|,(?=\s*[a-záéíóúñ])/i).map((s) => leerCanasta(s)).filter(Boolean);
    if (!items.length) { b.borrarEstado(uid); return false; }
  } else {
    return false;
  }
  b.borrarEstado(uid);

  const f = b.fruver(miembro.fruver_id);
  const ahora = b.ahora();
  b.run('INSERT INTO facturas (fruver_id, creada_en, items) VALUES (?,?,?)', f.id, ahora, JSON.stringify(items));
  const bajas = new Map(b.q(`SELECT producto_clave, SUM(kg) kg FROM canastas WHERE fruver_id=? AND creada_en>=? AND estado<>'anulada' GROUP BY producto_clave`, f.id, ahora - 7 * DIA)
    .map((r) => [r.producto_clave, r.kg]));
  const deBaja = (clave) => bajas.get(clave) ?? [...bajas.entries()].filter(([k]) => k.split(' ')[0] === clave.split(' ')[0]).reduce((s, [, v]) => s + v, 0);
  const propios = preciosPropios(b, f.id);

  let comprado = 0, perdido = 0, valorPerdido = 0;
  const lineas = [];
  const consejos = [];
  for (const it of items) {
    const baja = Math.min(deBaja(it.clave), it.kg);
    comprado += it.kg;
    perdido += baja;
    valorPerdido += baja * precioKg(it.clave, propios);
    const pct = it.kg ? Math.round((baja / it.kg) * 100) : 0;
    lineas.push(`${esc(it.producto)}: compraste ${kg(it.kg)} kg y diste de baja ${kg(baja)} kg (${pct}%).`);
    if (baja >= 1) consejos.push(`${kg(Math.max(1, Math.round(baja / 2)))} kg menos de ${esc(it.producto.toLowerCase())}`);
  }
  const pctTotal = comprado ? Math.round((perdido / comprado) * 100) : 0;
  let t = `🧾 <b>Tu factura frente a tus bajas (últimos 7 días)</b>\n${leida ? '<i>Leí la foto así; si algo no cuadra, escríbemela.</i>\n' : ''}\n${lineas.join('\n')}\n\n`;
  t += `En total, el <b>${pctTotal}%</b> de lo que compraste terminó de baja (unos ${pesosAprox(valorPerdido)} al por mayor).`;
  if (consejos.length) t += `\nPara la próxima compra, prueba pedir ${unirLista(consejos)}.`;
  await b.tg.enviar(uid, t);
  return true;
}

// ---------- Datos de ejemplo para la demostración ----------

export async function cargarDemo(b, uid, miembro) {
  const f = b.fruver(miembro.fruver_id);
  b.run('DELETE FROM canastas WHERE fruver_id=? AND demo=1', f.id);
  const dias = String(f.dias || '2,6').split(',').filter(Boolean).map(Number);
  const hoy = inicioDia(b.ahora());
  let semilla = (f.id * 7919 + 17) % 2147483647;
  const azar = () => (semilla = (semilla * 48271) % 2147483647) / 2147483647;
  // Lo que más da de baja el ejemplo del documento (Q.A.P.): unos 117 kg por semana.
  const productos = [['Naranja', 0.30], ['Guayaba', 0.22], ['Tomate', 0.18], ['Limón', 0.10], ['Papaya', 0.10], ['Banano', 0.10]];
  const porDia = 117 / Math.max(1, dias.length);
  let total = 0;
  let n = 0;
  for (let k = 28; k >= 1; k--) {
    const inicio = hoy - k * DIA;
    const p = partes(inicio);
    if (!dias.includes(p.semana)) continue;
    const factor = (p.semana === 2 ? 1.3 : 0.9) * (0.8 + azar() * 0.4);
    let num = 0;
    for (const [nombre, peso] of productos) {
      const kilos = Math.round(porDia * factor * peso * (0.7 + azar() * 0.6) * 2) / 2;
      if (kilos < 2) continue;
      num++;
      const r = azar();
      const destino = r < 0.6 ? 'destinatario' : r < 0.9 ? 'finca' : 'compost';
      const creada = inicio + (7 * 60 + Math.floor(azar() * 90)) * 60 * 1000;
      b.run(`INSERT INTO canastas (fruver_id, dia, num, producto, producto_clave, kg, origen, registrado_por, creada_en, estado, destino, destino_en, entrega, demo)
          VALUES (?,?,?,?,?,?,'demo',?,?,'cerrada',?,?,?,1)`,
        f.id, claveDia(inicio), num, nombre, claveProducto(nombre), kilos, uid, creada, destino, creada + 6 * 60 * 60 * 1000,
        destino === 'destinatario' ? (azar() < 0.7 ? 'recoge' : 'domicilio') : null);
      total += kilos;
      n++;
    }
  }
  return b.tg.enviar(
    uid,
    `🧪 Cargué ${n} canastas de ejemplo (${kg(total)} kg) en tus días de abastecimiento de las últimas 4 semanas. ` +
      'Quedan marcadas como ejemplo: no se publican ni salen en la página pública.\n\nMíralas en tu informe 👇  (/borrardemo las quita)',
    teclado([[boton('📊 Informe de la semana', 'informe:semana'), boton('📊 Informe del mes', 'informe:mes')]]),
  );
}

export async function borrarDemo(b, uid, miembro) {
  const r = b.run('DELETE FROM canastas WHERE fruver_id=? AND demo=1', miembro.fruver_id);
  return b.tg.enviar(uid, r.rowsWritten ? `🧹 Borré ${r.rowsWritten} canastas de ejemplo. Tus informes ahora solo usan datos reales.` : 'No tenías datos de ejemplo.');
}
