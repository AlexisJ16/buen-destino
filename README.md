# Buen Destino

Bot de Telegram que hace realidad la propuesta del caso BecaTech+: cada frutería registra en segundos lo que da de baja (foto de la canasta + "naranja 8"), el bot lo publica en el grupo de la zona y cocinas, fundaciones y fincas lo reservan escribiendo el código (`QAP 3`). A las 2 p.m. pregunta el destino de lo que nadie reservó, y cada sábado y fin de mes manda el informe para comprar mejor.

Costo: $0. Telegram (bots gratis, sin aprobación) + Cloudflare Workers plan gratis (sin tarjeta): servidor siempre encendido, base de datos SQLite, tareas cada 5 minutos e IA para notas de voz y facturas.

## Ponerlo en vivo (una sola vez)

1. **Telegram:** en @BotFather escribe `/newbot` y guarda el token.
2. **Cloudflare:** en el menú izquierdo de dash.cloudflare.com abre *Compute → Workers & Pages* y pulsa el botón azul *Create application* (también sirve Ctrl+K → *Create Worker*). Elige *Import a repository → GitHub*, autoriza solo este repositorio, selecciónalo, deja el nombre `buen-destino`, el comando de build vacío y el de deploy `npx wrangler deploy`, y pulsa *Deploy*.
3. Cuando termine, en el Worker ve a *Settings → Variables and Secrets → Add*: tipo **Secret**, nombre `BOT_TOKEN`, valor el token de BotFather. Pulsa *Deploy* para guardarlo.
4. Abre `https://buen-destino.<tu-subdominio>.workers.dev`. La página conecta el bot con Telegram sola y queda "En vivo".
5. Escríbele `/admin` al bot (@buen_destino_bot): el primero que lo hace queda como administrador, y con `/admin invitar` sacas un enlace de un solo uso para sumar a otro.
6. En Telegram crea un grupo (por ejemplo *Canastas Bellavista*) y agrega el bot como administrador: el grupo queda como zona. Solo los administradores de Buen Destino pueden abrir zonas; si un desconocido mete el bot a su grupo, el bot se sale.

Cada push a `main` se despliega solo.

Por terminal, si prefieres: `npm install`, `npx wrangler login`, `npx wrangler deploy`, `npx wrangler secret put BOT_TOKEN`.

## Cómo se usa

| Quién | Qué hace |
|---|---|
| Frutería | `/start` → 4 preguntas (nombre, dirección, teléfono, días de abastecimiento). Cada canasta: foto con `naranja 8` (o foto + nota de voz). Al terminar: `listo`. |
| Grupo de la zona | Recibe las fotos y el listado con dirección, kilos, hora límite y un botón de reserva por canasta. |
| Destinatario | Toca *Reservar* o escribe `QAP 3`. La primera vez responde 4 preguntas. Elige `1 voy yo` o `2 domicilio` y recibe el contacto. |
| Cierre | A la hora límite (2 p.m., `/hora` la cambia) el bot pregunta: `1 finca - 2 compost - 3 contenedor`. `/cierre` lo hace al instante. |
| Informes | Sábado 6 p.m. y último día del mes 7 p.m. También `/informe` y `/informe mes`. `/factura` compara la compra al mayorista con las bajas. |

Otros comandos: `/equipo` (enlace para empleados), `/perfil`, `/codigo`, `/precio tomate 2800`, `/demo` (4 semanas de ejemplo, marcadas como tal; `/borrardemo` las quita), `/admin`, `/admin invitar`, `/plan QAP grande` y `/borrarme` (cada persona borra sus propios datos).

Precios al por mayor de Cali (SIPSA-DANE, los del documento): naranja $1.552, limón $3.796, guayaba $1.852 y $2.400 el kilo para lo demás.

## Código

- `src/index.js` rutas del Worker y tarea programada
- `src/cerebro.js` Durable Object con la base de datos y el enrutamiento de mensajes
- `src/fruver.js`, `src/destinatario.js`, `src/grupo.js`, `src/informes.js` cada parte del flujo
- `src/texto.js` entiende "naranja 8", "8 kilos de naranja", "Naranja, ocho" y "QAP 3"
- `src/ia.js` notas de voz (Whisper) y lectura de facturas (Llama 4 Scout), con plan B escrito si fallan
- `src/pagina.js` página en vivo con las cifras, la actividad y el QR del bot

`npm test` corre el Worker real contra un Telegram simulado y recorre todo el flujo (82 verificaciones, incluidas las de seguridad y /borrarme).
