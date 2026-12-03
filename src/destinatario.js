// Los destinatarios: cocinas, comedores, fundaciones, fincas, restaurantes y vecinos.
// Se inscriben una vez y reservan escribiéndole al bot el código de la canasta.

import { boton, teclado, pedirContacto, quitarTeclado, enlace } from './telegram.js';
import { esc, kg, sinTildes } from './texto.js';
import { hora } from './tiempo.js';
import * as grupo from './grupo.js';

const TIPOS = {
  cocina: { boton: '🍳 Cocina o comedor', nombre: 'cocina', alguien: 'Una cocina' },
  fundacion: { boton: '🤝 Fundación', nombre: 'fundación', alguien: 'Una fundación' },
  finca: { boton: '🐷 Finca', nombre: 'finca', alguien: 'Una finca' },
  restaurante: { boton: '🍽️ Restaurante', nombre: 'restaurante', alguien: 'Un restaurante' },
  hogar: { boton: '🏠 Cliente o familia', nombre: 'cliente', alguien: 'Una familia' },
};

// ---------- Inscripción (una sola vez) ----------

export async function iniciarRegistro(b, from, pendiente) {
  const ya = b.destinatario(from.id);
  b.guardarEstado(from.id, { tipo: 'reg_dest', paso: 'nombre', datos: {}, pendiente });
  const intro = pendiente
    ? '🙌 Antes de reservar necesito unos datos. Se piden <b>una sola vez</b>.'
    : ya ? '✏️ <b>Actualizar tus datos</b>' : '🙌 <b>Inscribirte para recibir canastas</b> (se hace una sola vez y es gratis)';
  return b.tg.enviar(from.id, `${intro}\n\n<b>1/4</b> ¿Quién eres? Escribe el nombre de tu cocina, comedor, fundación, finca o restaurante, o tu nombre.`, quitarTeclado);
}

export async function pasoDeRegistro(b, m, est) {
  const uid = m.from.id;
  const t = (m.text || '').trim();
  const d = est.datos;
  switch (est.paso) {
    case 'nombre':
      if (!t) { await b.tg.enviar(uid, 'Escríbeme el nombre, por ejemplo: <i>Comedor de la cuadra</i>'); return true; }
      d.nombre = t.slice(0, 60);
      est.paso = 'tipo';
      b.guardarEstado(uid, est);
      await b.tg.enviar(uid, '¿Qué eres?', teclado(Object.entries(TIPOS).map(([k, v]) => [boton(v.boton, `tipo:${k}`)])));
      return true;
    case 'tipo': {
      const s = sinTildes(t.toLowerCase());
      const tipo = Object.keys(TIPOS).find((k) => s.includes(k) || s.includes(TIPOS[k].nombre)) || (s.includes('comedor') ? 'cocina' : s ? 'hogar' : null);
      if (!tipo) { await b.tg.enviar(uid, 'Toca una de las opciones de arriba.'); return true; }
      await elegirTipo(b, m.from, tipo);
      return true;
    }
    case 'lugar':
      if (!t) { await b.tg.enviar(uid, 'Escríbeme el barrio o la dirección.'); return true; }
      d.lugar = t.slice(0, 120);
      est.paso = 'transporte';
      b.guardarEstado(uid, est);
      await b.tg.enviar(uid, '<b>3/4</b> ¿Tienes transporte para recoger las canastas?', teclado([[boton('Sí', 'trans:si'), boton('No', 'trans:no')]]));
      return true;
    case 'transporte': {
      const s = sinTildes(t.toLowerCase());
      if (/^s[ií]?\b|^si/.test(s)) await elegirTransporte(b, m.from, true);
      else if (/^no\b/.test(s)) await elegirTransporte(b, m.from, false);
      else await b.tg.enviar(uid, 'Toca <b>Sí</b> o <b>No</b>.');
      return true;
    }
    case 'telefono': {
      const tel = m.contact?.phone_number || (t.replace(/\D/g, '').length >= 7 ? t.replace(/[^\d+]/g, '').slice(0, 20) : null);
      if (!tel) { await b.tg.enviar(uid, 'Toca <b>📱 Compartir mi número</b> o escríbelo.', pedirContacto); return true; }
      d.telefono = tel;
      await terminarRegistro(b, m.from, est);
      return true;
    }
    default:
      b.borrarEstado(uid);
      return false;
  }
}

export async function elegirTipo(b, from, tipo) {
  const est = b.estado(from.id);
  if (!est || est.tipo !== 'reg_dest' || est.paso !== 'tipo' || !TIPOS[tipo]) return null;
  est.datos.tipo = tipo;
  est.paso = 'lugar';
  b.guardarEstado(from.id, est);
  return b.tg.enviar(from.id, `${TIPOS[tipo].boton} ✅\n\n<b>2/4</b> ¿Dónde quedas? Escribe el barrio o la dirección.`);
}

export async function elegirTransporte(b, from, si) {
  const est = b.estado(from.id);
  if (!est || est.tipo !== 'reg_dest' || est.paso !== 'transporte') return null;
  est.datos.transporte = si;
  est.paso = 'telefono';
  b.guardarEstado(from.id, est);
  return b.tg.enviar(from.id, '<b>4/4</b> ¿A qué número te contacta la frutería cuando reserves? Toca el botón o escríbelo.', pedirContacto);
}

async function terminarRegistro(b, from, est) {
  const uid = from.id;
  const d = est.datos;
  const nuevo = !b.destinatario(uid);
  b.run(`INSERT OR REPLACE INTO destinatarios (user_id, nombre, tipo, lugar, transporte, telefono, usuario, creado_en)
      VALUES (?,?,?,?,?,?,?, COALESCE((SELECT creado_en FROM destinatarios WHERE user_id=?), ?))`,
    uid, d.nombre, d.tipo, d.lugar, d.transporte ? 1 : 0, d.telefono, from.username || null, uid, b.ahora());
  b.borrarEstado(uid);
  if (nuevo) b.actividad(`Se inscribió un destinatario (${TIPOS[d.tipo]?.nombre || 'otro'})`);

  const zonas = b.zonasActivas().filter((z) => z.invitacion);
  let t = `✅ Listo, <b>${esc(d.nombre)}</b>, quedaste inscrito en Buen Destino.\n\n` +
    'Cuando una frutería publique en el grupo de tu zona, toca el botón de la canasta o escríbeme su código (ej. <code>QAP 3</code>). El primero en reservar se la lleva, y te paso el contacto para recoger o pedir domicilio.';
  if (zonas.length) t += '\n\nSi aún no estás en el grupo de tu zona, entra aquí:';
  await b.tg.enviar(uid, t, { ...quitarTeclado });
  if (zonas.length) await b.tg.enviar(uid, zonas.map((z) => `👉 ${esc(z.nombre)}`).join('\n'), teclado(zonas.map((z) => [enlace(`Grupo ${z.nombre}`, z.invitacion)])));
  if (est.pendiente) return reservarPorId(b, from, est.pendiente);
  return null;
}

export function textoPerfil(d) {
  return `🙌 <b>${esc(d.nombre)}</b> (${TIPOS[d.tipo]?.nombre || d.tipo})\nDónde: ${esc(d.lugar)}\nTransporte: ${d.transporte ? 'sí' : 'no'}\nTeléfono: ${esc(d.telefono)}`;
}

export async function ayuda(b, uid) {
  return b.tg.enviar(
    uid,
    '🙌 <b>Cómo reservar una canasta</b>\n\n' +
      '1. Mira las canastas en el grupo de tu zona.\n' +
      '2. Toca <b>Reservar</b> o escríbeme el código, por ejemplo <code>QAP 3</code>. El primero en reservar se la lleva.\n' +
      '3. Dime si vas tú o si pides domicilio, y te paso el contacto de la frutería.\n\n' +
      'Es gratis. Si una canasta tiene precio, se paga directo a la frutería.\n/perfil para ver o cambiar tus datos, /borrarme para borrarlos.',
  );
}

// ---------- Reservar ----------

export async function reservarPorCodigo(b, from, f, num) {
  const c = b.uno(`SELECT * FROM canastas WHERE fruver_id=? AND num=? AND demo=0 AND estado<>'registrada'
      ORDER BY creada_en DESC LIMIT 1`, f.id, num);
  if (!c) {
    const pendiente = b.uno(`SELECT 1 FROM canastas WHERE fruver_id=? AND num=? AND demo=0 AND estado='registrada'`, f.id, num);
    return b.tg.enviar(from.id, pendiente
      ? `La canasta ${num} del ${esc(f.codigo)} todavía no se ha publicado. Te aparecerá en el grupo en un momento.`
      : `No encuentro la canasta ${num} del ${esc(f.codigo)}. Revisa el código en el grupo de tu zona.`);
  }
  return reservar(b, from, c);
}

export async function reservarPorId(b, from, id) {
  const c = b.canasta(id);
  if (!c || c.demo) return b.tg.enviar(from.id, 'No encuentro esa canasta. Revisa el grupo de tu zona.');
  return reservar(b, from, c);
}

async function reservar(b, from, c) {
  const uid = from.id;
  if (!b.destinatario(uid)) return iniciarRegistro(b, from, c.id);
  const f = b.fruver(c.fruver_id);
  const pub = c.publicacion_id ? b.publicacion(c.publicacion_id) : null;
  const ahora = b.ahora();

  if (c.estado === 'reservada' && c.reservado_por === uid) {
    if (!c.entrega) return preguntarEntrega(b, uid, c, f);
    return b.tg.enviar(uid, `La canasta ${c.num} del ${esc(f.codigo)} ya es tuya 👍`);
  }
  if (c.estado === 'reservada' || c.destino === 'destinatario') {
    return b.tg.enviar(uid, `😕 La canasta ${c.num} del ${esc(f.codigo)} ya la reservó alguien más. Mira las otras en el grupo.`);
  }
  if (c.estado === 'anulada') return b.tg.enviar(uid, `La canasta ${c.num} del ${esc(f.codigo)} fue retirada.`);
  if (c.estado !== 'publicada' || !pub || pub.cerrada_en || ahora > pub.limite) {
    return b.tg.enviar(uid, `⏱️ La canasta ${c.num} del ${esc(f.codigo)} ya cerró. Estate pendiente del grupo en el próximo día de abastecimiento.`);
  }

  // El primero en responder se la lleva: esta actualización es atómica.
  const r = b.run(`UPDATE canastas SET estado='reservada', reservado_por=?, reservado_en=?, destino='destinatario', destino_en=?
      WHERE id=? AND estado='publicada'`, uid, ahora, ahora, c.id);
  if (r.rowsWritten !== 1) return b.tg.enviar(uid, `😕 La canasta ${c.num} del ${esc(f.codigo)} ya la reservó alguien más.`);

  const d = b.destinatario(uid);
  b.actividad(`${TIPOS[d.tipo]?.alguien || 'Alguien'} reservó la canasta ${c.num} del ${f.codigo} (${kg(c.kg)} kg)`);
  await preguntarEntrega(b, uid, b.canasta(c.id), f);
  await grupo.avisar(b, c.publicacion_id, `🔒 La canasta ${c.num} del ${esc(f.codigo)} ya está reservada.`);
  await grupo.actualizarListado(b, c.publicacion_id);
  return null;
}

async function preguntarEntrega(b, uid, c, f) {
  b.guardarEstado(uid, { tipo: 'entrega', canasta: c.id });
  return b.tg.enviar(
    uid,
    `✅ Es tuya: <b>${esc(c.producto.toLowerCase())}, ${kg(c.kg)} kg</b>, en ${esc(f.nombre)}.\n¿Cómo la recoges?\n1 - voy yo\n2 - domicilio`,
    teclado([[boton('1 Voy yo', `ent:${c.id}:1`), boton('2 Domicilio', `ent:${c.id}:2`)]]),
  );
}

export async function elegirEntrega(b, uid, canastaId, modo) {
  const c = b.canasta(canastaId);
  const est = b.estado(uid);
  if (est?.tipo === 'entrega' && est.canasta === canastaId) b.borrarEstado(uid);
  if (!c || c.reservado_por !== uid || c.estado !== 'reservada') return b.tg.enviar(uid, 'Esa reserva ya no está activa.');
  if (c.entrega) return b.tg.enviar(uid, `Ya me habías dicho: ${c.entrega === 'domicilio' ? 'domicilio' : 'vas tú'} 👍`);
  b.run('UPDATE canastas SET entrega=? WHERE id=?', modo, c.id);

  const f = b.fruver(c.fruver_id);
  const d = b.destinatario(uid);
  const pub = b.publicacion(c.publicacion_id);
  const avisarA = pub?.publicada_por || c.registrado_por;
  const quien = `<b>${esc(d.nombre)}</b> (${TIPOS[d.tipo]?.nombre || d.tipo}, ${esc(d.lugar)}${d.transporte ? '' : ', sin transporte'})`;
  const liberar = teclado([[boton('Ya no la necesito', `soltar:${c.id}`)]]);
  const entregada = teclado([[boton('✅ Ya la entregué', `entregada:${c.id}`)]]);

  if (modo === 'domicilio') {
    await b.tg.enviar(uid, `🛵 Te paso el contacto de <b>${esc(f.nombre)}</b> para que acuerden el domicilio, la tarifa y la hora.`, liberar);
    await b.tg.contacto(uid, f.telefono, f.nombre);
    await b.tg.enviar(avisarA, `🛵 ${quien} reservó la <b>canasta ${c.num}</b> (${esc(c.producto)}, ${kg(c.kg)} kg) y pidió domicilio. Te paso su contacto para acordar la tarifa.`, entregada);
  } else {
    await b.tg.enviar(uid, `👍 Listo. Recógela en <b>${esc(f.nombre)}</b>, ${esc(f.direccion)}, antes de las ${hora(pub?.limite || b.ahora())} Di que vienes por la <b>canasta ${c.num}</b> de Buen Destino. Este es su contacto:`, liberar);
    await b.tg.contacto(uid, f.telefono, f.nombre);
    await b.tg.enviar(avisarA, `🙌 ${quien} reservó la <b>canasta ${c.num}</b> (${esc(c.producto)}, ${kg(c.kg)} kg) y pasa a recogerla. Te paso su contacto.`, entregada);
  }
  await b.tg.contacto(avisarA, d.telefono, d.nombre);
  return null;
}

export async function soltar(b, uid, canastaId) {
  const c = b.canasta(canastaId);
  if (!c || c.reservado_por !== uid || c.estado !== 'reservada') return b.tg.enviar(uid, 'Esa reserva ya no está activa.');
  const pub = b.publicacion(c.publicacion_id);
  const f = b.fruver(c.fruver_id);
  if (!pub || pub.cerrada_en || b.ahora() > pub.limite) return b.tg.enviar(uid, `Esa publicación ya cerró. Si no vas a ir, avísale directo a ${esc(f.nombre)}.`);
  b.run(`UPDATE canastas SET estado='publicada', reservado_por=NULL, reservado_en=NULL, entrega=NULL, destino=NULL, destino_en=NULL WHERE id=?`, c.id);
  const est = b.estado(uid);
  if (est?.tipo === 'entrega' && est.canasta === c.id) b.borrarEstado(uid);
  const d = b.destinatario(uid);
  await b.tg.enviar(uid, 'Listo, la liberé para que otra persona la aproveche. Gracias por avisar 🙏');
  await grupo.avisar(b, c.publicacion_id, `🔓 La canasta ${c.num} del ${esc(f.codigo)} vuelve a estar disponible.`);
  await grupo.actualizarListado(b, c.publicacion_id);
  await b.tg.enviar(pub.publicada_por, `ℹ️ ${esc(d?.nombre || 'El destinatario')} ya no necesita la canasta ${c.num}; volvió a quedar disponible en el grupo.`);
  return null;
}
