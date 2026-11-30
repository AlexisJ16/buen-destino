// El grupo de la zona: donde se publican las canastas y se avisa cuando alguien reserva.

import { boton, enlace, teclado, enFilas } from './telegram.js';
import { leerCodigo, esc, kg, pesos } from './texto.js';
import { hora } from './tiempo.js';
import * as destinatario from './destinatario.js';

const esGrupo = (chat) => chat && (chat.type === 'group' || chat.type === 'supergroup');

/** "Canastas Bellavista" -> "Bellavista" */
function nombreDeZona(titulo) {
  const limpio = String(titulo || '')
    .replace(/^\s*(canastas|grupo|zona|buen\s*destino)\b[\s\-:|]*/i, '')
    .replace(/^\s*(de|del)\s+/i, '')
    .trim();
  return limpio || String(titulo || 'Mi zona').trim();
}

// ---------- El listado que se publica ----------

export function textoListado(b, pubId) {
  const pub = b.publicacion(pubId);
  const f = b.fruver(pub.fruver_id);
  const lotes = b.q('SELECT * FROM canastas WHERE publicacion_id=? ORDER BY num', pubId);
  const bot = b.botUsuario();
  const abierta = !pub.cerrada_en;

  const lineas = lotes.map((l) => {
    const base = `Canasta ${l.num} - ${esc(l.producto)} - ${kg(l.kg)} kg${l.precio ? ` - ${pesos(l.precio)}` : ''}`;
    if (l.estado === 'reservada' || l.destino === 'destinatario') return `<s>${base}</s> ✅ reservada`;
    if (l.estado === 'anulada') return `<s>${base}</s> retirada`;
    if (!abierta) return `<s>${base}</s>`;
    return base;
  });
  const libres = abierta ? lotes.filter((l) => l.estado === 'publicada') : [];
  const conPrecio = lotes.some((l) => l.precio);

  let texto = `🧺 <b>Buen Destino</b>\n<b>${esc(f.nombre)}</b>\n${esc(f.direccion)}\nContacto: ${esc(f.contacto)}\n\n${lineas.join('\n')}\n\n`;
  if (abierta && libres.length) {
    texto += `<b>${conPrecio ? 'Las que no dicen precio son gratis.' : 'Gratis.'}</b> Recoger antes de las ${hora(pub.limite)}\n`;
    texto += `Para reservar, toca el botón o escríbele ${bot ? `a @${esc(bot)} ` : 'al bot '}el código, por ejemplo: <code>${esc(f.codigo)} ${libres[0].num}</code>`;
  } else if (abierta) {
    texto += 'Todas las canastas ya tienen destinatario 🎉';
  } else {
    texto += `⏱️ Cerrado a las ${hora(pub.cerrada_en)} Gracias por darle buen destino a la comida.`;
  }

  const filas = bot ? enFilas(libres.map((l) => enlace(`Reservar ${f.codigo} ${l.num}`, `https://t.me/${bot}?start=r${l.id}`)), 2) : [];
  return { texto, filas };
}

export async function publicarEnGrupo(b, pubId) {
  const pub = b.publicacion(pubId);
  const lotes = b.q('SELECT * FROM canastas WHERE publicacion_id=? ORDER BY num', pubId);
  const conFoto = lotes.filter((l) => l.foto);
  const pie = (l) => `Canasta ${l.num} - ${l.producto} - ${kg(l.kg)} kg`;

  if (conFoto.length === 1) {
    await b.tg.llamar('sendPhoto', { chat_id: pub.chat_id, photo: conFoto[0].foto, caption: pie(conFoto[0]) });
  } else if (conFoto.length > 1) {
    for (let i = 0; i < conFoto.length; i += 10) {
      await b.tg.llamar('sendMediaGroup', {
        chat_id: pub.chat_id,
        media: conFoto.slice(i, i + 10).map((l) => ({ type: 'photo', media: l.foto, caption: pie(l) })),
      });
    }
  }
  const { texto, filas } = textoListado(b, pubId);
  const r = await b.tg.enviar(pub.chat_id, texto, filas.length ? teclado(filas) : {});
  if (!r.ok) return false;
  b.run('UPDATE publicaciones SET mensaje_id=? WHERE id=?', r.result.message_id, pubId);
  return true;
}

export async function actualizarListado(b, pubId) {
  const pub = b.publicacion(pubId);
  if (!pub?.mensaje_id) return;
  const { texto, filas } = textoListado(b, pubId);
  await b.tg.editar(pub.chat_id, pub.mensaje_id, texto, { reply_markup: { inline_keyboard: filas } });
}

export async function avisar(b, pubId, texto) {
  const pub = b.publicacion(pubId);
  if (!pub) return;
  await b.tg.enviar(pub.chat_id, texto, pub.mensaje_id ? { reply_parameters: { message_id: pub.mensaje_id, allow_sending_without_reply: true } } : {});
}

// ---------- El bot entra o sale de un grupo ----------

export async function cambioDelBot(b, cm) {
  const chat = cm.chat;
  if (!esGrupo(chat)) return;
  const estado = cm.new_chat_member?.status;
  if (estado === 'member' || estado === 'administrator') {
    let z = b.uno('SELECT * FROM zonas WHERE chat_id=?', chat.id);
    const nueva = !z;
    // Solo un administrador de Buen Destino crea zonas nuevas (antes de que haya uno, cualquiera).
    if (!z && b.admins().length && !b.esAdmin(cm.from?.id)) {
      await b.tg.enviar(chat.id, 'Solo el equipo de Buen Destino puede abrir una zona nueva. Si quieres una para tu barrio, pídele al administrador que agregue el bot a este grupo.');
      await b.tg.llamar('leaveChat', { chat_id: chat.id });
      return;
    }
    if (!z) {
      const id = b.uno('INSERT INTO zonas (nombre, titulo, chat_id, activa, creada_en) VALUES (?,?,?,1,?) RETURNING id',
        nombreDeZona(chat.title), chat.title, chat.id, b.ahora()).id;
      z = b.zona(id);
      // Las fruterías que se inscribieron antes de que existiera un grupo quedan en esta zona.
      b.run('UPDATE fruvers SET zona_id=? WHERE zona_id IS NULL', id);
      b.actividad(`Nueva zona: ${z.nombre}`);
    } else {
      b.run('UPDATE zonas SET activa=1, titulo=? WHERE id=?', chat.title, z.id);
    }
    if (estado === 'administrator' && !z.invitacion) {
      const inv = await b.tg.llamar('createChatInviteLink', { chat_id: chat.id, name: 'Buen Destino' });
      if (inv.ok) b.run('UPDATE zonas SET invitacion=? WHERE id=?', inv.result.invite_link, z.id);
    }
    if (nueva) await bienvenidaZona(b, chat.id, z.id);
  } else if (estado === 'left' || estado === 'kicked') {
    b.run('UPDATE zonas SET activa=0 WHERE chat_id=?', chat.id);
  }
}

async function bienvenidaZona(b, chatId, zonaId) {
  const z = b.zona(zonaId);
  const bot = b.botUsuario();
  await b.tg.enviar(
    chatId,
    `👋 ¡Hola! Soy <b>Buen Destino</b>.\nEste grupo queda como la zona <b>${esc(z.nombre)}</b>: aquí publico las canastas que las fruterías de la zona dan de baja, con dirección, producto, kilos y hora límite.\n\n` +
      '<b>Para reservar:</b> toca el botón de la canasta o escríbeme en privado su código (ej. <code>QAP 3</code>). El primero en reservar se la lleva.\n' +
      'Inscribirse es gratis y se hace una sola vez 👇',
    bot ? teclado([[enlace('🙌 Inscribirme para recibir', `https://t.me/${bot}?start=g${zonaId}`)], [enlace('🧺 Inscribir mi frutería', `https://t.me/${bot}?start=fruver`)]]) : {},
  );
}

function migrarGrupo(b, viejo, nuevo) {
  const zv = b.uno('SELECT * FROM zonas WHERE chat_id=?', viejo);
  const zn = b.uno('SELECT * FROM zonas WHERE chat_id=?', nuevo);
  if (zv && zn) {
    b.run('UPDATE fruvers SET zona_id=? WHERE zona_id=?', zv.id, zn.id);
    b.run('UPDATE publicaciones SET zona_id=? WHERE zona_id=?', zv.id, zn.id);
    b.run('DELETE FROM zonas WHERE id=?', zn.id);
  }
  if (zv) b.run('UPDATE zonas SET chat_id=?, activa=1, invitacion=COALESCE(invitacion, ?) WHERE id=?', nuevo, zn?.invitacion ?? null, zv.id);
  b.run('UPDATE publicaciones SET chat_id=? WHERE chat_id=?', nuevo, viejo);
}

// ---------- Mensajes dentro del grupo ----------

export async function alMensajeDeGrupo(b, m) {
  const chat = m.chat;
  if (!esGrupo(chat)) return;
  if (m.migrate_to_chat_id) return migrarGrupo(b, chat.id, m.migrate_to_chat_id);
  if (m.migrate_from_chat_id) return migrarGrupo(b, m.migrate_from_chat_id, chat.id);
  if (m.new_chat_title) {
    b.run('UPDATE zonas SET titulo=? WHERE chat_id=?', m.new_chat_title, chat.id);
    return;
  }

  const z = b.uno('SELECT * FROM zonas WHERE chat_id=?', chat.id);
  const bot = b.botUsuario();

  if (m.new_chat_members) {
    const personas = m.new_chat_members.filter((u) => !u.is_bot);
    if (!personas.length || !z || !bot) return;
    const nombres = personas.map((u) => esc(u.first_name)).join(', ');
    return b.tg.enviar(
      chat.id,
      `👋 Bienvenido${personas.length > 1 ? 's' : ''}, ${nombres}. Aquí salen las canastas de las fruterías de ${esc(z.nombre)}. Para reservar, inscríbete una vez con el bot 👇`,
      teclado([[enlace('🙌 Inscribirme', `https://t.me/${bot}?start=g${z.id}`)]]),
    );
  }

  const texto = (m.text || '').trim();
  if (!texto) return;

  if (texto.startsWith('/')) {
    const [primero, ...resto] = texto.split(/\s+/);
    const [cmd, destino] = primero.slice(1).split('@');
    if (destino && bot && destino.toLowerCase() !== bot.toLowerCase()) return;
    if (cmd.toLowerCase() === 'zona') return renombrarZona(b, m, z, resto.join(' ').trim());
    if (cmd.toLowerCase() === 'start' || cmd.toLowerCase() === 'ayuda') {
      if (z) return bienvenidaZona(b, chat.id, z.id);
    }
    return;
  }

  // Alguien escribió un código en el grupo (respondiendo al bot): "QAP 3".
  const cod = leerCodigo(texto);
  const f = cod ? b.fruverPorCodigo(cod.codigo) : null;
  if (!f) return;
  if (b.destinatario(m.from.id)) {
    await destinatario.reservarPorCodigo(b, m.from, f, cod.num);
    return b.tg.enviar(chat.id, `📩 ${esc(m.from.first_name)}, te escribí en privado.`, { reply_parameters: { message_id: m.message_id } });
  }
  const c = b.uno(`SELECT id FROM canastas WHERE fruver_id=? AND num=? AND demo=0 AND estado='publicada' ORDER BY creada_en DESC LIMIT 1`, f.id, cod.num);
  if (!bot) return;
  return b.tg.enviar(
    chat.id,
    `${esc(m.from.first_name)}, para reservar escríbeme en privado (la primera vez te pido unos datos).`,
    { reply_parameters: { message_id: m.message_id }, ...teclado([[enlace(c ? `Reservar ${f.codigo} ${cod.num}` : 'Abrir el bot', `https://t.me/${bot}?start=${c ? `r${c.id}` : 'recibir'}`)]]) },
  );
}

async function renombrarZona(b, m, z, nombre) {
  if (!z) return;
  const miembro = await b.tg.llamar('getChatMember', { chat_id: m.chat.id, user_id: m.from.id });
  const esAdminGrupo = miembro.ok && ['creator', 'administrator'].includes(miembro.result.status);
  if (!nombre) return b.tg.enviar(m.chat.id, `Este grupo es la zona <b>${esc(z.nombre)}</b>. Un administrador puede cambiarla con <code>/zona Nombre</code>.`);
  if (!esAdminGrupo) return b.tg.enviar(m.chat.id, 'Solo los administradores del grupo pueden cambiar el nombre de la zona.');
  b.run('UPDATE zonas SET nombre=? WHERE id=?', nombre.slice(0, 40), z.id);
  return b.tg.enviar(m.chat.id, `✅ Este grupo ahora es la zona <b>${esc(nombre.slice(0, 40))}</b>.`);
}
