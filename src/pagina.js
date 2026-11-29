// Página pública del prototipo: muestra en vivo lo que pasa en el bot (para proyectar en la entrevista).

import qrcode from 'qrcode-generator';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function qrSvg(texto) {
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" role="img" aria-label="Código QR para abrir el bot"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" rx="2" fill="#f4f7f5"/><path d="${d}" fill="#0b100e"/></svg>`;
}

const ICONO = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 13h22l-2.2 11.2A3 3 0 0 1 21.9 27H10.1a3 3 0 0 1-2.9-2.8L5 13Z" fill="currentColor" opacity=".18"/><path d="M5 13h22l-2.2 11.2A3 3 0 0 1 21.9 27H10.1a3 3 0 0 1-2.9-2.8L5 13Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 13l4-7M22 13l-4-7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="19.5" r="3" fill="var(--naranja)"/></svg>`;

export function paginaInicio(e, aviso = null) {
  const bot = e.bot;
  const enlace = bot ? `https://t.me/${bot}` : null;
  const datos = JSON.stringify(e).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Buen Destino</title>
<meta name="description" content="Bot de Telegram que registra lo que cada frutería da de baja y lo conecta con cocinas, fundaciones y fincas cercanas.">
<meta name="theme-color" content="#0b100e">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(ICONO.replace('var(--naranja)', '#ff9b48').replace(/currentColor/g, '#5ee08f'))}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet">
<style>
  :root {
    --fondo: #0b100e; --capa: #111916; --capa2: #16201c; --borde: #22302a; --texto: #e9f1ec; --suave: #93a79d;
    --verde: #5ee08f; --verde-osc: #1f6b43; --naranja: #ff9b48; --rojo: #ff6b6b;
    --mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body { margin: 0; background: var(--fondo); color: var(--texto); font: 16px/1.55 'DM Sans', system-ui, sans-serif; }
  body::before { content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 0;
    background: radial-gradient(900px 500px at 85% -10%, rgba(94,224,143,.10), transparent 60%),
                radial-gradient(700px 400px at -10% 30%, rgba(255,155,72,.06), transparent 60%);
  }
  body::after { content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 0; opacity: .35;
    background-image: linear-gradient(rgba(255,255,255,.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.025) 1px, transparent 1px);
    background-size: 44px 44px; mask-image: linear-gradient(to bottom, black, transparent 70%);
  }
  .envoltura { position: relative; z-index: 1; max-width: 1120px; margin: 0 auto; padding: 0 20px; }
  a { color: inherit; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 22px 0; gap: 12px; }
  .marca { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 18px; letter-spacing: -.01em; text-decoration: none; }
  .marca svg { width: 30px; height: 30px; color: var(--verde); }
  .vivo { display: inline-flex; align-items: center; gap: 8px; font: 500 12px/1 var(--mono); color: var(--suave);
    border: 1px solid var(--borde); border-radius: 999px; padding: 8px 12px; background: rgba(17,25,22,.7); white-space: nowrap; }
  .punto { width: 8px; height: 8px; border-radius: 50%; background: var(--verde); box-shadow: 0 0 0 0 rgba(94,224,143,.6); animation: latido 2s infinite; }
  .punto.apagado { background: var(--suave); animation: none; }
  @keyframes latido { 0% { box-shadow: 0 0 0 0 rgba(94,224,143,.55); } 70% { box-shadow: 0 0 0 9px rgba(94,224,143,0); } 100% { box-shadow: 0 0 0 0 rgba(94,224,143,0); } }

  .heroe { display: grid; grid-template-columns: 1.35fr .65fr; gap: 40px; align-items: center; padding: 36px 0 44px; }
  .etiqueta { font: 600 12px/1 var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--verde); }
  h1 { font-size: clamp(34px, 5.4vw, 58px); line-height: 1.04; letter-spacing: -.035em; margin: 14px 0 18px; font-weight: 700; }
  h1 em { font-style: normal; color: var(--naranja); }
  .lead { color: var(--suave); font-size: 18px; max-width: 560px; margin: 0 0 26px; }
  .acciones { display: flex; flex-wrap: wrap; gap: 12px; }
  .boton { display: inline-flex; align-items: center; gap: 10px; padding: 13px 20px; border-radius: 12px; font-weight: 700; text-decoration: none; transition: transform .15s ease, background .15s ease; }
  .boton:hover { transform: translateY(-1px); }
  .boton.principal { background: var(--verde); color: #06130c; }
  .boton.principal:hover { background: #7ff0a8; }
  .boton.fantasma { border: 1px solid var(--borde); color: var(--texto); background: rgba(17,25,22,.6); }
  .boton svg { width: 18px; height: 18px; }

  .qr { background: linear-gradient(180deg, var(--capa2), var(--capa)); border: 1px solid var(--borde); border-radius: 20px; padding: 20px; text-align: center; }
  .qr svg { width: 100%; max-width: 220px; display: block; margin: 0 auto 14px; }
  .qr p { margin: 0; color: var(--suave); font-size: 14px; }
  .qr b { color: var(--texto); font-family: var(--mono); font-weight: 600; }

  .aviso { border: 1px solid rgba(255,155,72,.45); background: rgba(255,155,72,.08); color: #ffd2ad; border-radius: 14px; padding: 14px 16px; margin: 8px 0 0; font-size: 15px; }

  .cifras { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 18px; }
  .cifra { background: var(--capa); border: 1px solid var(--borde); border-radius: 16px; padding: 18px 18px 16px; position: relative; overflow: hidden; }
  .cifra::after { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 2px; background: linear-gradient(90deg, var(--verde), transparent); opacity: .7; }
  .cifra.naranja::after { background: linear-gradient(90deg, var(--naranja), transparent); }
  .cifra .n { font: 600 clamp(28px, 4vw, 40px)/1.05 var(--mono); letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
  .cifra .n small { font-size: .45em; color: var(--suave); margin-left: 4px; letter-spacing: 0; }
  .cifra .t { color: var(--suave); font-size: 14px; margin-top: 6px; }
  .cifra.destello .n { animation: destello 1.2s ease; }
  @keyframes destello { 0% { color: var(--verde); } 100% { color: var(--texto); } }

  .doble { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 64px; }
  .panel { background: var(--capa); border: 1px solid var(--borde); border-radius: 16px; overflow: hidden; }
  .panel h2 { margin: 0; padding: 14px 18px; font: 600 13px/1 var(--mono); color: var(--suave); border-bottom: 1px solid var(--borde); display: flex; justify-content: space-between; align-items: center; letter-spacing: .02em; }
  .panel h2 span { color: var(--verde); }
  .feed { list-style: none; margin: 0; padding: 6px 0; }
  .feed li { display: grid; grid-template-columns: 76px 1fr; gap: 10px; padding: 9px 18px; font-size: 15px; border-bottom: 1px dashed rgba(34,48,42,.7); }
  .feed li:last-child { border-bottom: 0; }
  .feed time { font: 400 12px/1.9 var(--mono); color: var(--suave); }
  .feed li.nuevo { animation: entra .6s ease; }
  @keyframes entra { from { background: rgba(94,224,143,.12); } to { background: transparent; } }
  .vacio { padding: 26px 18px; color: var(--suave); font-size: 15px; }
  .zonas { padding: 16px 18px; display: grid; gap: 12px; }
  .zona { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 14px; border: 1px solid var(--borde); border-radius: 12px; background: var(--capa2); }
  .zona b { font-weight: 700; }
  .zona a { font: 600 13px/1 var(--mono); color: var(--verde); text-decoration: none; white-space: nowrap; }
  .disponibles { padding: 0 18px 18px; color: var(--suave); font-size: 15px; }
  .disponibles strong { color: var(--naranja); font-family: var(--mono); }
  .probar { margin: 0 18px 18px; padding: 14px 14px 14px 34px; border: 1px dashed var(--borde); border-radius: 12px; color: var(--suave); font-size: 14px; display: grid; gap: 6px; }
  .probar b { color: var(--texto); font-weight: 500; }
  .probar code { font-family: var(--mono); color: var(--verde); font-size: 13px; }
  .probar li::marker { font-family: var(--mono); color: var(--verde); }

  .seccion-titulo { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin: 0 0 18px; }
  .seccion-titulo h2 { font-size: clamp(24px, 3vw, 32px); letter-spacing: -.02em; margin: 0; }
  .seccion-titulo p { color: var(--suave); margin: 0; max-width: 460px; }
  .pasos { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 64px; }
  .paso { background: var(--capa); border: 1px solid var(--borde); border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
  .paso .num { font: 600 12px/1 var(--mono); color: var(--verde); }
  .paso h3 { margin: 0; font-size: 17px; letter-spacing: -.01em; }
  .paso p { margin: 0; color: var(--suave); font-size: 14px; }
  .chat { background: #0d1411; border: 1px solid var(--borde); border-radius: 12px; padding: 10px; display: grid; gap: 6px; font-size: 13px; margin-top: auto; }
  .b { max-width: 92%; padding: 7px 10px; border-radius: 10px; line-height: 1.35; }
  .b.yo { justify-self: end; background: var(--verde-osc); color: #e9fff1; border-bottom-right-radius: 3px; }
  .b.bot { justify-self: start; background: var(--capa2); border: 1px solid var(--borde); border-bottom-left-radius: 3px; }
  .b code { font-family: var(--mono); font-size: 12px; }
  .foto { display: block; height: 46px; border-radius: 6px; margin-bottom: 5px; background: repeating-linear-gradient(45deg, rgba(255,155,72,.35) 0 6px, rgba(255,155,72,.18) 6px 12px); display: grid; place-items: center; font: 600 13px var(--mono); color: #fff; }

  footer { border-top: 1px solid var(--borde); padding: 22px 0 34px; color: var(--suave); font-size: 14px; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  footer code { font-family: var(--mono); color: var(--verde); }

  @media (max-width: 900px) {
    .heroe { grid-template-columns: 1fr; gap: 26px; padding-top: 18px; }
    .qr { display: grid; grid-template-columns: 120px 1fr; gap: 16px; align-items: center; text-align: left; }
    .qr svg { margin: 0; }
    .cifras { grid-template-columns: repeat(2, 1fr); }
    .doble { grid-template-columns: 1fr; }
    .pasos { grid-template-columns: repeat(2, 1fr); }
    .seccion-titulo { flex-direction: column; align-items: flex-start; gap: 6px; }
  }
  @media (max-width: 560px) {
    .envoltura { padding: 0 16px; }
    .pasos { grid-template-columns: 1fr; }
    .vivo .lugar { display: none; }
    .lead { font-size: 16px; }
    .boton { flex: 1 1 auto; justify-content: center; }
  }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
</style>
</head>
<body>
<div class="envoltura">
  <header>
    <a class="marca" href="/">${ICONO}<span>Buen Destino</span></a>
    <span class="vivo"><span class="punto${e.configurado ? '' : ' apagado'}" id="punto"></span><span id="estado">${e.configurado ? 'En vivo' : 'Sin conectar'}</span><span class="lugar">&nbsp;- Cali, Colombia</span></span>
  </header>

  <section class="heroe">
    <div>
      <div class="etiqueta">Prototipo funcional - Bot de Telegram</div>
      <h1>Lo que sale de la estantería encuentra <em>quién lo aproveche.</em></h1>
      <p class="lead">Cada frutería registra en segundos lo que da de baja, con una foto y "naranja 8". El bot lo publica en el grupo de la zona y cocinas, fundaciones y fincas cercanas lo reservan con un mensaje.</p>
      <div class="acciones">
        ${enlace ? `<a class="boton principal" href="${esc(enlace)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.9 4.3 18.7 19.5c-.2 1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.2l-4.8-1.5c-1-.3-1-1 .2-1.5L20.5 3c.9-.3 1.6.2 1.4 1.3Z"/></svg>Abrir @${esc(bot)}</a>` : ''}
        <a class="boton fantasma" href="#como">Cómo funciona</a>
      </div>
      ${aviso ? `<p class="aviso">${esc(aviso)}</p>` : ''}
    </div>
    ${enlace ? `<div class="qr">${qrSvg(enlace)}<p>Escanea para probarlo<br><b>@${esc(bot)}</b></p></div>` : ''}
  </section>

  <section aria-label="Cifras en vivo">
    <div class="cifras">
      <div class="cifra"><div class="n" id="c-kg">0<small>kg</small></div><div class="t">registrados con foto, hora y destino</div></div>
      <div class="cifra"><div class="n" id="c-canastas">0</div><div class="t" id="c-hoy">canastas</div></div>
      <div class="cifra naranja"><div class="n" id="c-pct">-</div><div class="t">llegó a destinatarios y no a la basura</div></div>
      <div class="cifra"><div class="n" id="c-red">0</div><div class="t" id="c-red-t">destinatarios inscritos</div></div>
    </div>
    <div class="doble">
      <div class="panel">
        <h2>actividad en vivo <span id="reloj"></span></h2>
        <ul class="feed" id="feed"></ul>
      </div>
      <div class="panel">
        <h2>grupos de zona <span id="n-zonas"></span></h2>
        <div class="zonas" id="zonas"></div>
        <div class="disponibles" id="disponibles"></div>
        <ol class="probar">
          <li>Escanea el QR y toca <b>Quiero recibir canastas</b> (4 preguntas, una sola vez).</li>
          <li>Entra al grupo de la zona y mira las canastas publicadas.</li>
          <li>Escríbele al bot el código, por ejemplo <code>QAP 3</code>. El primero se la lleva.</li>
        </ol>
      </div>
    </div>
  </section>

  <section id="como">
    <div class="seccion-titulo">
      <h2>Cómo funciona</h2>
      <p>Sin descargar nada ni comprar equipos: usa las canastas y básculas que la frutería ya tiene.</p>
    </div>
    <div class="pasos">
      <article class="paso"><span class="num">01 - la frutería</span><h3>Registra cada canasta</h3><p>El día de abastecimiento, una foto por canasta con el producto y los kilos.</p>
        <div class="chat"><div class="b yo"><span class="foto">8 kg</span>naranja 8</div><div class="b bot">Etiqueta lista:<br><b>Canasta 3 - Naranja - 8 kg</b><br>Martes 24-nov, 7:42 a.m.</div><div class="b yo">listo</div></div></article>
      <article class="paso"><span class="num">02 - el grupo de la zona</span><h3>Todos la ven al instante</h3><p>Con "listo" el bot publica dirección, productos, kilos y hora límite.</p>
        <div class="chat"><div class="b bot"><b>Aliado Super Inter QAP</b><br>Canasta 1 - Guayaba - 6 kg<br>Canasta 3 - Naranja - 8 kg<br><b>Gratis.</b> Recoger antes de las 2 p.m.</div><div class="b bot">🔒 La canasta 3 del QAP ya está reservada.</div></div></article>
      <article class="paso"><span class="num">03 - el destinatario</span><h3>Reserva con un mensaje</h3><p>El primero en escribir el código se la lleva y recibe el contacto.</p>
        <div class="chat"><div class="b yo"><code>QAP 3</code></div><div class="b bot">Es tuya: naranja, 8 kg. ¿Cómo la recoges?<br>1 voy yo - 2 domicilio</div><div class="b yo">2</div></div></article>
      <article class="paso"><span class="num">04 - el informe</span><h3>Comprar mejor</h3><p>Cada sábado y fin de mes: qué se perdió, cuánto costó y qué pedir menos.</p>
        <div class="chat"><div class="b bot">Diste de baja <b>506 kg</b> (unos $1,2 millones). Si das de baja 10% menos, ahorras unos <b>$121.000 al mes</b>.</div></div></article>
    </div>
  </section>

  <footer>
    <span>Buen Destino - prototipo para BecaTech+ 2026</span>
    <span>Telegram + Cloudflare Workers - costo <code>$0</code></span>
  </footer>
</div>
<script>
(() => {
  let estado = ${datos};
  let vistos = new Set();
  const $ = (id) => document.getElementById(id);
  const kg = (n) => (Math.round(n * 10) / 10).toLocaleString('es-CO');
  const texto = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function poner(id, html) {
    const el = $(id);
    if (el.innerHTML !== html) { el.innerHTML = html; const c = el.closest('.cifra'); if (c && vistos.size) { c.classList.remove('destello'); void c.offsetWidth; c.classList.add('destello'); } }
  }
  function pintar(e) {
    poner('c-kg', kg(e.kg) + '<small>kg</small>');
    poner('c-canastas', String(e.canastas));
    $('c-hoy').textContent = e.hoy.canastas ? 'canastas (' + e.hoy.canastas + ' hoy, ' + kg(e.hoy.kg) + ' kg)' : 'canastas';
    poner('c-pct', e.pct_destinatarios == null ? '-' : e.pct_destinatarios + '<small>%</small>');
    poner('c-red', String(e.destinatarios));
    $('c-red-t').textContent = (e.destinatarios === 1 ? 'destinatario inscrito' : 'destinatarios inscritos') + ' y ' + e.fruvers + (e.fruvers === 1 ? ' frutería' : ' fruterías');
    const feed = $('feed');
    if (!e.actividad.length) feed.innerHTML = '<li class="vacio" style="display:block">Aún no hay movimiento. Inscribe una frutería en el bot y registra la primera canasta.</li>';
    else {
      feed.innerHTML = e.actividad.slice(0, 8).map((a) => '<li class="' + (vistos.size && !vistos.has(a.en + a.texto) ? 'nuevo' : '') + '"><time>' + texto(a.hora) + '</time><span>' + texto(a.texto) + '</span></li>').join('');
    }
    vistos = new Set(e.actividad.map((a) => a.en + a.texto).concat(['_']));
    $('n-zonas').textContent = e.zonas.length ? e.zonas.length : '';
    $('zonas').innerHTML = e.zonas.length
      ? e.zonas.map((z) => '<div class="zona"><b>' + texto(z.nombre) + '</b>' + (z.invitacion ? '<a href="' + texto(z.invitacion) + '" target="_blank" rel="noopener">unirse →</a>' : '<span style="color:var(--suave);font-size:13px">grupo de Telegram</span>') + '</div>').join('')
      : '<div class="vacio" style="padding:4px 0">Ninguna todavía. Agrega el bot a un grupo de Telegram (por ejemplo "Canastas Bellavista") y queda creada.</div>';
    $('disponibles').innerHTML = e.disponibles ? 'Ahora mismo hay <strong>' + e.disponibles + '</strong> ' + (e.disponibles === 1 ? 'canasta disponible' : 'canastas disponibles') + ' para reservar.' : '';
    const d = new Date(e.ahora - 5 * 3600 * 1000);
    $('reloj').textContent = String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
  }
  pintar(estado);
  async function refrescar() {
    try {
      const r = await fetch('/api/estado', { cache: 'no-store' });
      if (r.ok) { estado = await r.json(); pintar(estado); $('punto').classList.toggle('apagado', !estado.configurado); $('estado').textContent = estado.configurado ? 'En vivo' : 'Sin conectar'; }
    } catch (_) {}
  }
  setInterval(() => { if (!document.hidden) refrescar(); }, 4000);
})();
</script>
</body>
</html>`;
}

export function paginaConfiguracion(r) {
  const ok = r.ok;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Buen Destino</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b100e;color:#e9f1ec;font:17px/1.5 system-ui,sans-serif;padding:16px}
.c{max-width:520px;background:#111916;border:1px solid #22302a;border-radius:18px;padding:28px}h1{margin:0 0 10px;font-size:24px}a{color:#5ee08f}p{color:#93a79d}</style></head>
<body><div class="c">${ok
    ? `<h1>✅ Bot conectado</h1><p>Telegram ya le envía los mensajes a <b>@${esc(r.bot)}</b>.</p><p><a href="https://t.me/${esc(r.bot)}">Abrir el bot</a> - <a href="/">Ver la página en vivo</a></p>`
    : `<h1>⚠️ Falta un paso</h1><p>${esc(r.error)}</p><p>Revisa que el secreto <b>BOT_TOKEN</b> esté guardado en Cloudflare (Settings → Variables and Secrets) y vuelve a abrir esta página.</p>`}</div></body></html>`;
}
