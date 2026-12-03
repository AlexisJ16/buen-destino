// Todo lo que hace la frutería: inscribirse, registrar canastas, publicar con "listo",
// cerrar a las 2 p.m. y decir a dónde fue lo que nadie reservó.

import { boton, teclado, pedirContacto, quitarTeclado } from './telegram.js';
import { leerCanasta, leerCodigo, leerDias, esListo, esc, kg, pesos, sugerirCodigo, normalizarCodigo, claveProducto, sinTildes, unirLista } from './texto.js';
import { claveDia, fechaCorta, horaExacta, hora, partes, aTs, DIAS, DIAS_CORTOS, MINUTO, HORA } from './tiempo.js';
import { transcribir } from './ia.js';
import { PLANES } from './precios.js';
import * as grupo from './grupo.js';

// ---------- Inscripción: cuatro preguntas por chat ----------

export async function iniciarRegistro(b, from) {
  const uid = from.id;
  const miembro = b.miembro(uid);
  if (miembro && miembro.rol !== 'dueño') {
    const f = b.fruver(miembro.fruver_id);
    return b.tg.enviar(uid, `Ya haces parte del equipo de <b>${esc(f.nombre)}</b>. Solo el dueño puede cambiar los datos de la frutería.`);
  }
  const datos = miembro ? { fruverId: miembro.fruver_id } : {};
  b.guardarEstado(uid, { tipo: 'reg_fruver', paso: 'nombre', datos });
  const titulo = miembro ? '✏️ <b>Actualizar los datos de tu frutería</b>' : '🧺 <b>Inscribir tu frutería</b> (son 4 preguntas)';
  return b.tg.enviar(uid, `${titulo}\n\n<b>1/4</b> ¿Cómo se llama tu negocio?`, quitarTeclado);
}

function tecladoDias(sel) {
  const orden = [1, 2, 3, 4, 5, 6, 0];
  const btn = (d) => boton(`${sel.includes(d) ? '✅ ' : ''}${DIAS_CORTOS[d]}`, `dia:${d}`);
  return { inline_keyboard: [orden.slice(0, 4).map(btn), orden.slice(4).map(btn), [boton('Listo ➡️', 'dia:ok')]] };
}

export async function pasoDeRegistro(b, m, est) {
  const uid = m.from.id;
  const t = (m.text || '').trim();
  const d = est.datos;
  switch (est.paso) {
    case 'nombre':
      if (!t) return b.tg.enviar(uid, 'Escríbeme el nombre de tu negocio, por ejemplo: <i>Aliado Super Inter QAP</i>').then(() => true);
      d.nombre = t.slice(0, 60);
      est.paso = 'direccion';
      b.guardarEstado(uid, est);
      await b.tg.enviar(uid, '<b>2/4</b> ¿Cuál es la dirección? Incluye el barrio.\nEj: <i>Calle 13 Oeste # 3-43, Bellavista</i>');
      return true;
    case 'direccion':
      if (!t) return b.tg.enviar(uid, 'Escríbeme la dirección con el barrio.').then(() => true);
      d.direccion = t.slice(0, 120);
      est.paso = 'telefono';
      b.guardarEstado(uid, est);
      await b.tg.enviar(uid, '<b>3/4</b> ¿A qué número te pueden contactar los destinatarios que reserven? Toca el botón o escríbelo.', pedirContacto);
      return true;
    case 'telefono': {
      const tel = m.contact?.phone_number || (t.replace(/\D/g, '').length >= 7 ? t.replace(/[^\d+]/g, '').slice(0, 20) : null);
      if (!tel) return b.tg.enviar(uid, 'Toca <b>📱 Compartir mi número</b> o escríbelo, por ejemplo 3001234567.', pedirContacto).then(() => true);
      d.telefono = tel;
      d.contacto = m.from.first_name || d.nombre;
      d.dias = [];
      est.paso = 'dias';
      b.guardarEstado(uid, est);
      await b.tg.enviar(uid, 'Gracias 👍', quitarTeclado);
      await b.tg.enviar(uid, '<b>4/4</b> ¿Qué días te abasteces? Toca los días y luego <b>Listo</b>.', { reply_markup: tecladoDias([]) });
      return true;
    }
    case 'dias': {
      const dias = leerDias(t);
      if (!dias.length) return b.tg.enviar(uid, 'Toca los días de abastecimiento en los botones de arriba y luego <b>Listo</b>.').then(() => true);
      d.dias = dias;
      await despuesDeDias(b, m.from, est);
      return true;
    }
    case 'zona':
      await b.tg.enviar(uid, 'Toca el botón de tu zona.');
      return true;
    default:
      b.borrarEstado(uid);
      return false;
  }
}

export async function marcarDia(b, cb, valor) {
  const uid = cb.from.id;
  const est = b.estado(uid);
  if (!est || est.tipo !== 'reg_fruver' || est.paso !== 'dias') return 'Ese paso ya terminó.';
  if (valor === 'ok') {
    if (!est.datos.dias.length) return 'Elige al menos un día.';
    await b.tg.llamar('editMessageReplyMarkup', { chat_id: uid, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } });
    await despuesDeDias(b, cb.from, est);
    return null;
  }
  const dia = parseInt(valor, 10);
  const sel = new Set(est.datos.dias);
  if (sel.has(dia)) sel.delete(dia); else sel.add(dia);
  est.datos.dias = [...sel].sort();
  b.guardarEstado(uid, est);
  await b.tg.llamar('editMessageReplyMarkup', { chat_id: uid, message_id: cb.message.message_id, reply_markup: tecladoDias(est.datos.dias) });
  return null;
}

async function despuesDeDias(b, from, est) {
  const zonas = b.zonasActivas();
  if (zonas.length > 1) {
    est.paso = 'zona';
    b.guardarEstado(from.id, est);
    return b.tg.enviar(from.id, '¿En qué zona queda tu frutería?', teclado(zonas.map((z) => [boton(z.nombre, `zona:${z.id}`)])));
  }
  return terminarRegistro(b, from, est, zonas[0]?.id ?? null);
}

export async function elegirZona(b, from, zonaId) {
  const est = b.estado(from.id);
  if (!est || est.tipo !== 'reg_fruver' || est.paso !== 'zona') return null;
  return terminarRegistro(b, from, est, b.zona(zonaId) ? zonaId : null);
}

function codigoLibre(b, base, propio = null) {
  const letras = 'BCDEFGHJKLMNPRSTUVWXYZ';
  let c = base;
  for (let i = 0; i < letras.length; i++) {
    const otro = b.fruverPorCodigo(c);
    if (!otro || otro.id === propio) return c;
    c = base + letras[i];
  }
  return base + Date.now().toString(36).replace(/\d/g, '').slice(-3).toUpperCase();
}

async function terminarRegistro(b, from, est, zonaId) {
  const uid = from.id;
  const d = est.datos;
  const ahora = b.ahora();
  let fid = d.fruverId;
  if (fid) {
    b.run('UPDATE fruvers SET nombre=?, direccion=?, telefono=?, contacto=?, dias=?, zona_id=COALESCE(?, zona_id) WHERE id=?',
      d.nombre, d.direccion, d.telefono, d.contacto, d.dias.join(','), zonaId, fid);
  } else {
    const codigo = codigoLibre(b, sugerirCodigo(d.nombre));
    fid = b.uno(`INSERT INTO fruvers (nombre, codigo, codigo_norm, direccion, telefono, contacto, dias, zona_id, creado_en)
        VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`,
      d.nombre, codigo, normalizarCodigo(codigo), d.direccion, d.telefono, d.contacto, d.dias.join(','), zonaId, ahora).id;
    b.run('INSERT OR REPLACE INTO miembros (user_id, fruver_id, rol, nombre, creado_en) VALUES (?,?,?,?,?)', uid, fid, 'dueño', d.contacto, ahora);
    b.actividad(`Se inscribió una frutería: ${d.nombre}`);
  }
  b.borrarEstado(uid);
  const f = b.fruver(fid);
  const zona = f.zona_id ? b.zona(f.zona_id) : null;
  const dias = unirLista(f.dias.split(',').map((x) => DIAS[Number(x)]));
  await b.tg.enviar(
    uid,
    `✅ <b>${esc(f.nombre)}</b> quedó ${d.fruverId ? 'actualizada' : 'inscrita en Buen Destino'}.\n\n` +
      `Tu código es <b>${esc(f.codigo)}</b>: tus canastas salen como <code>${esc(f.codigo)} 1</code>, <code>${esc(f.codigo)} 2</code>... (lo cambias con /codigo).\n` +
      `Zona: ${zona ? esc(zona.nombre) : 'aún sin grupo'} - Días de abastecimiento: ${dias} - Hora límite: ${f.hora_limite > 12 ? f.hora_limite - 12 : f.hora_limite} ${f.hora_limite >= 12 ? 'p.m.' : 'a.m.'}\n` +
      (d.fruverId ? '' : 'El primer mes es gratis.\n') +
      '\n<b>Cada día de abastecimiento:</b>\n' +
      '1. Pon cada producto que sale de la estantería en una canasta.\n' +
      '2. Mándame una foto de la canasta en la báscula con el nombre y los kilos: <code>naranja 8</code> (o la foto y una nota de voz).\n' +
      '3. Te devuelvo la etiqueta. Cuando termines, escribe <b>listo</b> y lo publico en el grupo de tu zona.' +
      (zona ? '' : '\n\n<i>Tu frutería aún no tiene grupo de zona: cuando agreguen el bot al grupo de Telegram de tu barrio, quedas en él.</i>'),
    teclado([[boton('🧪 Ver un informe de ejemplo', 'informe:demo')]]),
  );
  return null;
}

// ---------- Registrar canastas ----------

export async function fotoDeCanasta(b, m, miembro) {
  const uid = m.from.id;
  const foto = m.photo[m.photo.length - 1].file_id;
  const c = leerCanasta(m.caption);
  if (c) return crearCanasta(b, m.from, miembro, c, foto, 'foto');
  b.guardarEstado(uid, { tipo: 'foto', foto });
  return b.tg.enviar(uid, '📸 Recibí la foto. ¿Qué producto es y cuántos kilos? Escríbelo o mándame una nota de voz: <code>naranja 8</code>');
}

/** La foto llegó sin texto: ahora llega el producto (escrito o en nota de voz). */
export async function completarFoto(b, m, est) {
  const uid = m.from.id;
  const miembro = b.miembro(uid);
  if (!miembro) { b.borrarEstado(uid); return false; }
  if (m.text) {
    if (esListo(m.text)) {
      b.borrarEstado(uid);
      await b.tg.enviar(uid, '<i>La última foto no tenía producto ni kilos, así que no la registré.</i>');
      return false;
    }
    const c = leerCanasta(m.text);
    if (c) {
      b.borrarEstado(uid);
      await crearCanasta(b, m.from, miembro, c, est.foto, 'foto');
      return true;
    }
    if (leerCodigo(m.text)) return false;
    await b.tg.enviar(uid, 'No te entendí. Escribe el producto y los kilos, por ejemplo: <code>naranja 8</code>');
    return true;
  }
  if (m.voice || m.audio) {
    await vozDeCanasta(b, m, miembro, est.foto);
    return true;
  }
  if (m.photo) {
    const nueva = m.photo[m.photo.length - 1].file_id;
    const c = leerCanasta(m.caption);
    if (c) {
      await crearCanasta(b, m.from, miembro, c, nueva, 'foto');
      await b.tg.enviar(uid, 'Y la foto anterior, ¿qué producto es y cuántos kilos?');
      return true;
    }
    b.guardarEstado(uid, { tipo: 'foto', foto: nueva });
    await b.tg.enviar(uid, '📸 Recibí la foto. ¿Qué producto es y cuántos kilos? <code>naranja 8</code>');
    return true;
  }
  return false;
}

export async function vozDeCanasta(b, m, miembro, fotoPendiente) {
  const uid = m.from.id;
  await b.tg.llamar('sendChatAction', { chat_id: uid, action: 'typing' });
  const archivo = m.voice || m.audio;
  const bytes = archivo.file_size && archivo.file_size > 5_000_000 ? null : await b.tg.descargar(archivo.file_id);
  const texto = await transcribir(b.env, bytes);
  if (!texto) {
    if (fotoPendiente) b.guardarEstado(uid, { tipo: 'foto', foto: fotoPendiente });
    return b.tg.enviar(uid, 'No pude escuchar bien la nota de voz. Escríbeme el producto y los kilos, por ejemplo: <code>naranja 8</code>');
  }
  const c = leerCanasta(texto);
  if (!c) {
    if (fotoPendiente) b.guardarEstado(uid, { tipo: 'foto', foto: fotoPendiente });
    return b.tg.enviar(uid, `🎙️ Escuché: "${esc(texto)}"\nNo encontré el producto y los kilos. Dilo así: <i>naranja, ocho</i>, o escríbelo: <code>naranja 8</code>`);
  }
  if (fotoPendiente) b.borrarEstado(uid);
  return crearCanasta(b, m.from, miembro, c, fotoPendiente, 'voz', texto);
}

export async function crearCanasta(b, from, miembro, c, foto, origen, escuche = null) {
  const uid = from.id;
  if (!(c.kg > 0) || c.kg > 300) {
    return b.tg.enviar(uid, `¿${kg(c.kg)} kg en una canasta? Revisa los kilos y mándamelo de nuevo, por ejemplo: <code>naranja 8</code>`);
  }
  const f = b.fruver(miembro.fruver_id);
  const ahora = b.ahora();
  const dia = claveDia(ahora);
  const num = (b.uno('SELECT MAX(num) n FROM canastas WHERE fruver_id=? AND dia=? AND demo=0', f.id, dia)?.n || 0) + 1;
  const { id } = b.uno(
    `INSERT INTO canastas (fruver_id, dia, num, producto, producto_clave, kg, precio, foto, origen, registrado_por, creada_en, estado)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,'registrada') RETURNING id`,
    f.id, dia, num, c.producto, c.clave, c.kg, c.precio, foto, origen, uid, ahora,
  );
  const pend = b.uno(`SELECT COUNT(*) n, COALESCE(SUM(kg),0) kg FROM canastas WHERE fruver_id=? AND dia=? AND estado='registrada'`, f.id, dia);

  let t = escuche ? `🎙️ Escuché: "${esc(escuche)}"\n\n` : '';
  t += `🏷️ Etiqueta lista:\n<b>Canasta ${num} - ${esc(c.producto)} - ${kg(c.kg)} kg</b>\n${fechaCorta(ahora)}, ${horaExacta(ahora)}`;
  if (c.precio) t += `\nPrecio: ${pesos(c.precio)}`;
  t += `\nCódigo para reservar: <code>${esc(f.codigo)} ${num}</code>`;
  if (!foto) t += '\n<i>Sin foto. Para el registro de sanidad es mejor con foto de la canasta en la báscula.</i>';
  if (pend.n === 1) t += `\n\nMarca la canasta con el <b>${num}</b>, tápala y guárdala en la bodega. Sigue con la siguiente; cuando termines escribe <b>listo</b>.`;
  else t += `\n\nLlevas ${pend.n} canastas sin publicar (${kg(pend.kg)} kg). Cuando termines escribe <b>listo</b>.`;
  return b.tg.enviar(uid, t, teclado([[boton(`✖️ Anular canasta ${num}`, `anular:${id}`)]]));
}

export async function anular(b, cb, id) {
  const c = b.canasta(id);
  const miembro = b.miembro(cb.from.id);
  if (!c || !miembro || miembro.fruver_id !== c.fruver_id) return 'No encontré esa canasta.';
  if (c.estado === 'anulada') return 'Ya estaba anulada.';
  if (!['registrada', 'publicada'].includes(c.estado)) return 'Ya no se puede anular: ya fue reservada o cerrada.';
  b.run(`UPDATE canastas SET estado='anulada' WHERE id=?`, id);
  await b.tg.llamar('editMessageReplyMarkup', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } });
  if (c.publicacion_id) await grupo.actualizarListado(b, c.publicacion_id);
  await b.tg.enviar(cb.from.id, `✖️ Anulé la canasta ${c.num} (${esc(c.producto)}, ${kg(c.kg)} kg).`);
  return 'Canasta anulada';
}

// ---------- "listo": publicar en el grupo de la zona ----------

function calcularLimite(ahora, horaLimite) {
  const p = partes(ahora);
  let limite = aTs(p.anio, p.mes, p.dia, horaLimite || 14, 0);
  // Si ya pasó la hora límite (o falta muy poco), se dan 2 horas desde ahora, redondeadas al cuarto de hora.
  if (ahora > limite - 30 * MINUTO) limite = Math.ceil((ahora + 2 * HORA) / (15 * MINUTO)) * 15 * MINUTO;
  return limite;
}

export async function publicar(b, from, miembro) {
  const uid = from.id;
  const f = b.fruver(miembro.fruver_id);
  const ahora = b.ahora();
  const lotes = b.q(`SELECT * FROM canastas WHERE fruver_id=? AND dia=? AND estado='registrada' ORDER BY num`, f.id, claveDia(ahora));
  if (!lotes.length) {
    return b.tg.enviar(uid, 'No tienes canastas nuevas para publicar hoy. Mándame la foto de cada canasta con el nombre y los kilos, por ejemplo: <code>naranja 8</code>');
  }

  let zona = f.zona_id ? b.zona(f.zona_id) : null;
  if (!zona || !zona.activa || !zona.chat_id) {
    const zonas = b.zonasActivas();
    if (zonas.length === 1) {
      zona = zonas[0];
      b.run('UPDATE fruvers SET zona_id=? WHERE id=?', zona.id, f.id);
    } else {
      return b.tg.enviar(uid, 'Tu frutería todavía no tiene grupo de zona. Pídele a Buen Destino que agregue el bot a un grupo de Telegram de tu barrio y escribe <b>listo</b> otra vez.');
    }
  }

  const limite = calcularLimite(ahora, f.hora_limite);
  const pubId = b.uno(`INSERT INTO publicaciones (fruver_id, zona_id, chat_id, publicada_por, publicada_en, limite)
      VALUES (?,?,?,?,?,?) RETURNING id`, f.id, zona.id, zona.chat_id, uid, ahora, limite).id;
  b.run(`UPDATE canastas SET estado='publicada', publicacion_id=? WHERE fruver_id=? AND dia=? AND estado='registrada'`, pubId, f.id, claveDia(ahora));

  const ok = await grupo.publicarEnGrupo(b, pubId);
  const totalKg = lotes.reduce((s, l) => s + l.kg, 0);
  if (!ok) {
    b.run(`UPDATE canastas SET estado='registrada', publicacion_id=NULL WHERE publicacion_id=?`, pubId);
    b.run('DELETE FROM publicaciones WHERE id=?', pubId);
    return b.tg.enviar(uid, `No pude publicar en el grupo ${esc(zona.titulo || zona.nombre)}. Revisa que el bot siga en el grupo y escribe <b>listo</b> otra vez.`);
  }
  b.actividad(`${f.codigo} publicó ${lotes.length} ${lotes.length === 1 ? 'canasta' : 'canastas'} (${kg(totalKg)} kg) en ${zona.nombre}`);
  return b.tg.enviar(
    uid,
    `📣 Publiqué ${lotes.length === 1 ? 'tu canasta' : `tus ${lotes.length} canastas`} (${kg(totalKg)} kg) en el grupo <b>${esc(zona.titulo || zona.nombre)}</b>.\n` +
      `Se pueden reservar hasta las ${hora(limite)} Te aviso apenas alguien reserve.`,
    teclado([[boton('⏱️ Cerrar ya', `cerrar:${pubId}`)]]),
  );
}

// ---------- Cierre (2 p.m.) y destino final ----------

export async function cerrarPublicacion(b, pubId) {
  const pub = b.publicacion(pubId);
  if (!pub || pub.cerrada_en) return;
  const ahora = b.ahora();
  const r = b.run('UPDATE publicaciones SET cerrada_en=? WHERE id=? AND cerrada_en IS NULL', ahora, pubId);
  if (r.rowsWritten !== 1) return;
  b.run(`UPDATE canastas SET estado='sin_reserva' WHERE publicacion_id=? AND estado='publicada'`, pubId);
  await grupo.actualizarListado(b, pubId);

  const f = b.fruver(pub.fruver_id);
  const sin = b.q(`SELECT * FROM canastas WHERE publicacion_id=? AND estado='sin_reserva' ORDER BY num`, pubId);
  if (!sin.length) {
    await b.tg.enviar(pub.publicada_por, `⏱️ Cerré tu publicación de las ${hora(pub.publicada_en)}: todas las canastas encontraron destinatario 🎉`);
    return;
  }
  b.guardarEstado(pub.publicada_por, { tipo: 'destino', pub: pubId });
  await b.tg.enviar(
    pub.publicada_por,
    `⏱️ Son las ${hora(ahora)} y nadie reservó:\n${sin.map((l) => `Canasta ${l.num} - ${esc(l.producto)} - ${kg(l.kg)} kg`).join('\n')}\n\n` +
      '¿Cuál es su destino final? Responde 1, 2 o 3, o escribe otro destino:\n1 - Finca (animales)\n2 - Compost o fertilizante\n3 - Contenedor',
    teclado([[boton('1 Finca', `destino:${pubId}:finca`), boton('2 Compost', `destino:${pubId}:compost`), boton('3 Contenedor', `destino:${pubId}:contenedor`)]]),
  );
  b.actividad(`${f.codigo}: cierre de las ${hora(ahora)}`);
}

export async function cierreManual(b, uid, miembro, pubId = null) {
  if (!miembro) return null;
  const pub = pubId
    ? b.publicacion(pubId)
    : b.uno('SELECT * FROM publicaciones WHERE fruver_id=? AND cerrada_en IS NULL ORDER BY id DESC LIMIT 1', miembro.fruver_id);
  if (!pub || pub.fruver_id !== miembro.fruver_id) return b.tg.enviar(uid, 'No tienes canastas publicadas abiertas.');
  if (pub.cerrada_en) return b.tg.enviar(uid, 'Esa publicación ya estaba cerrada.');
  b.run('UPDATE publicaciones SET limite=?, publicada_por=? WHERE id=?', b.ahora(), uid, pub.id);
  return cerrarPublicacion(b, pub.id);
}

const DESTINOS = { 1: 'finca', finca: 'finca', 2: 'compost', compost: 'compost', fertilizante: 'compost', 3: 'contenedor', contenedor: 'contenedor', basura: 'contenedor' };
const NOMBRE_DESTINO = { finca: 'la finca', compost: 'compost o fertilizante', contenedor: 'el contenedor' };

export async function registrarDestino(b, uid, pubId, opcion) {
  const pub = b.publicacion(pubId);
  const miembro = b.miembro(uid);
  const est = b.estado(uid);
  if (est?.tipo === 'destino' && est.pub === pubId) b.borrarEstado(uid);
  if (!pub || !miembro || miembro.fruver_id !== pub.fruver_id) return null;
  const clave = sinTildes(String(opcion || '').toLowerCase()).replace(/[.!]/g, '').trim();
  const destino = DESTINOS[clave] || 'otro';
  const detalle = destino === 'otro' ? String(opcion).trim().slice(0, 80) : null;
  const r = b.uno(`SELECT COUNT(*) n, COALESCE(SUM(kg),0) kg FROM canastas WHERE publicacion_id=? AND estado='sin_reserva'`, pubId);
  if (!r.n) return b.tg.enviar(uid, 'El destino de esas canastas ya quedó registrado.');
  b.run(`UPDATE canastas SET estado='cerrada', destino=?, destino_detalle=?, destino_en=? WHERE publicacion_id=? AND estado='sin_reserva'`,
    destino, detalle, b.ahora(), pubId);
  const f = b.fruver(pub.fruver_id);
  const nombre = NOMBRE_DESTINO[destino] || esc(detalle);
  b.actividad(`${f.codigo}: ${kg(r.kg)} kg sin reservar fueron a ${destino === 'otro' ? 'otro destino' : NOMBRE_DESTINO[destino]}`);
  return b.tg.enviar(uid, `✅ Anotado: ${kg(r.kg)} kg a ${nombre}. Nada vuelve a la estantería.\nEl sábado te llega tu informe de la semana.`);
}

export async function marcarEntregada(b, cb, id) {
  const c = b.canasta(id);
  const miembro = b.miembro(cb.from.id);
  if (!c || !miembro || miembro.fruver_id !== c.fruver_id) return 'No encontré esa canasta.';
  if (!c.entregada_en) {
    b.run('UPDATE canastas SET entregada_en=? WHERE id=?', b.ahora(), id);
    const f = b.fruver(c.fruver_id);
    b.actividad(`${f.codigo} entregó la canasta ${c.num} (${kg(c.kg)} kg)`);
  }
  await b.tg.llamar('editMessageReplyMarkup', {
    chat_id: cb.message.chat.id,
    message_id: cb.message.message_id,
    reply_markup: { inline_keyboard: [[boton('✅ Entregada', 'nada')]] },
  });
  return '✅ Marcada como entregada';
}

// ---------- Equipo, ajustes y ayuda ----------

function aleatorio(n = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((x) => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
}

export async function equipo(b, uid, miembro) {
  const f = b.fruver(miembro.fruver_id);
  if (miembro.rol !== 'dueño') return b.tg.enviar(uid, 'Solo el dueño de la frutería puede invitar empleados.');
  let token = f.invitacion;
  if (!token) {
    token = aleatorio();
    b.run('UPDATE fruvers SET invitacion=? WHERE id=?', token, f.id);
  }
  const gente = b.q('SELECT nombre, rol FROM miembros WHERE fruver_id=? ORDER BY creado_en', f.id);
  const bot = b.botUsuario();
  return b.tg.enviar(
    uid,
    `👥 <b>Equipo de ${esc(f.nombre)}</b>\n${gente.map((g) => `- ${esc(g.nombre)} (${g.rol})`).join('\n')}\n\n` +
      'Para que un empleado registre canastas a nombre de la frutería, mándale este enlace. Entra con un toque:\n' +
      (bot ? `https://t.me/${bot}?start=e${token}` : `(el enlace aparece cuando el bot esté activado; código e${token})`),
  );
}

export async function unirseAlEquipo(b, from, token) {
  const uid = from.id;
  const f = b.uno('SELECT * FROM fruvers WHERE invitacion=?', token.toLowerCase());
  if (!f) return b.tg.enviar(uid, 'Ese enlace de invitación no es válido. Pídele uno nuevo al dueño de la frutería.');
  const actual = b.miembro(uid);
  if (actual?.rol === 'dueño' && actual.fruver_id !== f.id) {
    return b.tg.enviar(uid, 'Ya eres dueño de otra frutería en Buen Destino, así que no puedo sumarte a este equipo.');
  }
  if (!actual || actual.fruver_id !== f.id) {
    b.run('INSERT OR REPLACE INTO miembros (user_id, fruver_id, rol, nombre, creado_en) VALUES (?,?,?,?,?)', uid, f.id, 'empleado', from.first_name || 'Empleado', b.ahora());
    for (const d of b.q(`SELECT user_id FROM miembros WHERE fruver_id=? AND rol='dueño'`, f.id)) {
      await b.tg.enviar(d.user_id, `👥 ${esc(from.first_name || 'Alguien')} se unió al equipo de ${esc(f.nombre)}.`);
    }
  }
  await b.tg.enviar(uid, `✅ Ya haces parte del equipo de <b>${esc(f.nombre)}</b>.`);
  return ayuda(b, uid);
}

export async function cambiarCodigo(b, uid, miembro, arg) {
  const f = b.fruver(miembro.fruver_id);
  if (miembro.rol !== 'dueño') return b.tg.enviar(uid, 'Solo el dueño puede cambiar el código.');
  const nuevo = sinTildes(arg || '').replace(/[^A-Za-z]/g, '');
  if (nuevo.length < 2 || nuevo.length > 12) {
    return b.tg.enviar(uid, `Tu código es <b>${esc(f.codigo)}</b>. Para cambiarlo escribe, por ejemplo: <code>/codigo QAP</code> (solo letras, de 2 a 12).`);
  }
  const abiertas = b.uno('SELECT COUNT(*) n FROM publicaciones WHERE fruver_id=? AND cerrada_en IS NULL', f.id).n;
  if (abiertas) return b.tg.enviar(uid, 'Tienes canastas publicadas. Cambia el código cuando se cierren, para no confundir a los destinatarios.');
  const otro = b.fruverPorCodigo(nuevo);
  if (otro && otro.id !== f.id) return b.tg.enviar(uid, `El código ${esc(nuevo)} ya lo usa otra frutería. Prueba con otro.`);
  b.run('UPDATE fruvers SET codigo=?, codigo_norm=? WHERE id=?', nuevo, normalizarCodigo(nuevo), f.id);
  return b.tg.enviar(uid, `✅ Tu nuevo código es <b>${esc(nuevo)}</b>: tus canastas saldrán como <code>${esc(nuevo)} 1</code>, <code>${esc(nuevo)} 2</code>...`);
}

export async function cambiarHora(b, uid, miembro, arg) {
  const f = b.fruver(miembro.fruver_id);
  const h = parseInt(arg, 10);
  if (!(h >= 8 && h <= 20)) {
    return b.tg.enviar(uid, `La hora límite para recoger es a las <b>${f.hora_limite}:00</b>. Para cambiarla escribe la hora en formato de 24 horas, por ejemplo: <code>/hora 14</code>`);
  }
  b.run('UPDATE fruvers SET hora_limite=? WHERE id=?', h, f.id);
  return b.tg.enviar(uid, `✅ Desde ahora las canastas se reservan hasta las ${h > 12 ? h - 12 : h} ${h >= 12 ? 'p.m.' : 'a.m.'}`);
}

export async function cambiarPrecio(b, uid, miembro, arg) {
  const f = b.fruver(miembro.fruver_id);
  const m = String(arg || '').match(/^(.+?)\s+\$?\s*([\d.]+)$/);
  if (!m) {
    const propios = b.q('SELECT clave, precio FROM precios WHERE fruver_id=? ORDER BY clave', f.id);
    return b.tg.enviar(
      uid,
      'Los informes usan el precio al por mayor en Cali (SIPSA-DANE): naranja $1.552, limón $3.796, guayaba $1.852 y $2.400 el kilo para lo demás.\n\n' +
        (propios.length ? `Tus precios: ${propios.map((p) => `${p.clave} ${pesos(p.precio)}`).join(', ')}\n\n` : '') +
        'Para poner el precio al que tú compras: <code>/precio tomate 2800</code>',
    );
  }
  const clave = claveProducto(m[1]);
  const precio = parseInt(m[2].replace(/\./g, ''), 10);
  if (!(precio > 0 && precio < 100000)) return b.tg.enviar(uid, 'Ese precio no parece de un kilo. Ejemplo: <code>/precio tomate 2800</code>');
  b.run('INSERT OR REPLACE INTO precios (fruver_id, clave, precio) VALUES (?,?,?)', f.id, clave, precio);
  return b.tg.enviar(uid, `✅ ${esc(m[1].trim())}: ${pesos(precio)} el kilo. Lo uso en tus próximos informes.`);
}

export function textoPerfil(b, f, miembro) {
  const zona = f.zona_id ? b.zona(f.zona_id) : null;
  const dias = unirLista((f.dias || '').split(',').filter(Boolean).map((x) => DIAS[Number(x)]));
  return (
    `🧺 <b>${esc(f.nombre)}</b> (código ${esc(f.codigo)})\n` +
    `Dirección: ${esc(f.direccion)}\nTeléfono: ${esc(f.telefono)}\nContacto: ${esc(f.contacto)}\n` +
    `Días de abastecimiento: ${dias || '-'}\nHora límite para recoger: ${f.hora_limite}:00\n` +
    `Zona: ${zona ? esc(zona.nombre) : 'sin grupo aún'}\n` +
    `Tarifa: ${f.plan} (${pesos(PLANES[f.plan] || PLANES.mediana)} al mes, el primer mes gratis)\nTu rol: ${miembro.rol}`
  );
}

export async function ayuda(b, uid) {
  const miembro = b.miembro(uid);
  const f = b.fruver(miembro.fruver_id);
  const zona = f.zona_id ? b.zona(f.zona_id) : null;
  return b.tg.enviar(
    uid,
    `🧺 <b>${esc(f.nombre)}</b> - código ${esc(f.codigo)}\n\n` +
      '<b>Cada día de abastecimiento</b>\n' +
      '1. Foto de cada canasta en la báscula con el nombre y los kilos: <code>naranja 8</code> (o foto y nota de voz).\n' +
      `2. Escribe <b>listo</b> y publico todo en el grupo${zona ? ` de ${esc(zona.nombre)}` : ' de tu zona'}.\n` +
      `3. Te aviso quién reserva. A las ${f.hora_limite > 12 ? f.hora_limite - 12 : f.hora_limite} ${f.hora_limite >= 12 ? 'p.m.' : 'a.m.'} te pregunto a dónde va lo que nadie reservó.\n` +
      '4. Cada sábado y cada fin de mes te llega tu informe.\n\n' +
      '<b>Comandos</b>\n' +
      '/informe - tu informe de la semana (/informe mes)\n' +
      '/factura - compara la factura del mayorista con tus bajas\n' +
      '/cierre - cerrar ya lo publicado\n' +
      '/equipo - invitar a tus empleados\n' +
      '/perfil - tus datos (/codigo, /hora, /precio para ajustarlos)\n' +
      '/demo - cargar 4 semanas de ejemplo\n' +
      '/borrarme - borrar tus datos',
  );
}
