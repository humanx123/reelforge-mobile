# ReelForge Móvil

Crea Shorts y Reels animados desde el celular (Android o iPhone), con **tu propio FreeLLMAPI** como motor de IA.
Es la versión móvil de [ReelForge](https://github.com/humanx123/reelforge).

**[Descargar el APK y ver la guía paso a paso, con capturas](https://humanx123.github.io/reelforge-mobile/descargar/)** · [Versión web](https://humanx123.github.io/reelforge-mobile/)

## Tu propio servidor de IA en el teléfono (Termux)
**Desde el APK:** abre **Ajustes › Servidor en este teléfono (Termux)**. Si falta Termux, el botón te lleva a descargarlo; después, **▶ Instalar FreeLLMAPI** lanza el script. Sólo la primera vez Termux pide que pegues tú el comando (la app lo copia y abre Termux). Desde entonces funcionan los botones **Abrir**, **Claves**, **Panel**, **Actualizar** y **Apagar**.

**A mano:** instala [Termux desde F-Droid](https://f-droid.org/packages/com.termux/) (Android 7 o más nuevo, unos 500 MB libres), pega este comando y pulsa Enter:

```bash
curl -fsSL https://humanx123.github.io/reelforge-mobile/termux.sh | bash
```

Para activar también los botones de la app, termina el comando con `| bash -s -- --botones`: pone `allow-external-apps = true` en Termux, y Android sigue pidiendo tu permiso para cada app.

Instala [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) dentro del teléfono, crea su clave, te deja agregar todas las que quieras (ver abajo) **o tu propia IA** (Ollama, LM Studio o cualquier servidor compatible con OpenAI) y conecta la app con un toque. El servidor sólo escucha en `127.0.0.1` (salvo que actives `reelforge red`), guarda las claves cifradas y no activa servicios de terceros por su cuenta.

| Comando | Para qué |
| --- | --- |
| `reelforge` | Menú de claves y conexión con la app |
| `reelforge claves` | Agregar o quitar claves; el menú sigue abierto hasta que escribes `0` |
| `reelforge claves claude` | Ir directo a un proveedor, por nombre |
| `reelforge iniciar` / `reelforge detener` | Encender o apagar (enciéndelo después de reiniciar el teléfono) |
| `reelforge conectar` | Volver a vincular la app |
| `reelforge quitar` | Borrar el servidor y sus claves |

### Agregar más APIs, Claude incluido
1. En la app toca **Ajustes › Servidor en este teléfono › 🔑 Claves**, o escribe `reelforge claves` en Termux.
2. Escribe el número o el nombre del proveedor. Termux ofrece abrir la página donde se crea la clave.
3. Copia la clave, vuelve y pégala (no se muestra). Se comprueba antes de guardarse; si falla, puedes pegarla otra vez.
4. El menú vuelve a salir para agregar otra. Escribe `0` al terminar y, en la app, toca **⚡ Máxima potencia**.

| Grupo | Proveedores |
| --- | --- |
| Claude y los más fuertes | Claude (Anthropic), OpenRouter con saldo, Experiential Labs, Vercel AI Gateway, ChatGPT (OpenAI), DeepSeek |
| Con plan gratis | Gemini, Groq, NVIDIA NIM, OpenRouter (modelos gratis), Cerebras, Mistral, Z.ai, Cohere, Hugging Face, Cloudflare Workers AI |
| `m` | 27 más de la lista de FreeLLMAPI |
| `o` | Cualquier otra API compatible con OpenAI: su dirección y tu clave |
| `p` | Tu propia IA en la red |

La API de Anthropic se paga por uso. El menú recomienda el Sonnet más nuevo, que cuesta menos que Opus. Los precios y cupos gratis de cada servicio cambian: revísalos en su página.

### Agente Claude · Opus

Al encender el servidor, `reelforge` hace que el nombre «claude-opus» lo atienda **fusion**: hasta tres modelos tuyos responden y un juez escribe el texto final. Como juez elige tu Claude si agregaste su clave; si no, el modelo más fuerte que tengas.

- **No es el Opus de Anthropic**, salvo que agregues tu propia clave de Claude. Es el equivalente con los modelos que tengas.
- Cada respuesta hace unas cuatro peticiones en vez de una, y tarda más.
- `reelforge agente` muestra cómo está. `reelforge agente no` lo apaga y `reelforge agente si` lo enciende.
- Si cambias la fusión o el modelo de Opus en el panel, se respeta tu cambio.
- Otros programas pueden usarlo con el modelo `claude-opus-4-5`, en la API de OpenAI o en la de Anthropic.
- ¿Ya tenías el servidor? Escribe `reelforge actualizar`.

El código está en [`termux/`](termux) y [`public/termux.sh`](public/termux.sh).

## Claude o ChatGPT, directo
En **Ajustes › Claude o ChatGPT** pega tu clave API de Anthropic u OpenAI y toca **Conectar**. No hace falta servidor: la clave se guarda cifrada en tu aparato y sólo viaja a ese servicio. Se paga por uso, aparte de la suscripción: Claude Pro/Max y ChatGPT Plus no incluyen la clave API.

## Qué hace
1. **Guion**: a partir de un tema, y opcionalmente una fuente o tus notas.
   - **🔎 Investigar con fuentes reales**: un chat en Crear busca artículos en OpenAlex, PubMed y Crossref, responde citando sólo lo encontrado ([n] con DOI) y pasa las referencias elegidas a Fuente o notas. La escena tipo **cita** las usa.
   - En **Crear** eliges antes la **duración** (15 a 90 s u otra), el **ritmo**, cómo se anima (**Ilustrado**, **Cine 3D** o **Simple**), los **colores** y los **tipos de animación**. El guion y las escenas se escriben para eso; lo que no elijas lo decide la IA.
   - Con **variaciones A/B del gancho**, para elegir el más fuerte o probarlos como trial reels.
   - **➕ Más diálogo o contenido**: amplía el guion con diálogo, contexto, un ejemplo o detalle de los datos. Cada frase se puede **mostrar en pantalla o sólo narrar**.
2. **Escenas**: la IA planea una escena por frase.
   - **🎨 Ilustrado** (el modo inicial): una metáfora visual por frase, con dibujos grandes que actúan en 15 tipos de escena. Si la biblioteca no tiene un dibujo, la IA lo crea y la app lo limpia y lo revisa. El programa mide el plan y le pide a la IA corregir sólo las escenas flojas, para sacar más de los modelos gratis.
   - Puedes cambiar dibujos, titular y tipo de escena, o pedir **🎲 Otra idea**.
   - **Editor de escenas**: agrega, borra y mueve escenas con ↑/↓ (la de arriba va primero); cada una dura según su texto o los **segundos fijos** que pongas, y tiene un **tipo**: animación, titular, palabras, cifra, pregunta, cita, foto, dato o pausa. Si ya había voz, cada frase suena al inicio de su escena.
   - Los subtítulos son karaoke y pintan en color las palabras clave.
3. **Voz**: tres formas de ponerla, siempre sincronizada con las animaciones.
   - **🎬 Grabar sobre el video**: el reel corre en pantalla completa mientras lees la frase de abajo. La música del reel (también la compuesta con IA) suena bajito durante la toma y el video final la mezcla bajo tu voz.
     - *Yo marco el ritmo*: tocas la pantalla para pasar de frase y las animaciones esperan a tu voz.
     - *Sigo el video*: avanza solo, como un doblaje, a velocidad lenta, normal o rápida.
     - Al terminar, la app recorta los silencios y mueve cada escena al inicio real de su frase.
   - **🗣 ElevenLabs con tu propia clave**: la IA lee el guion con la voz que elijas. Cada escena entra con su frase.
   - **Sólo con el texto**: el teleprompter sencillo, sin video.
   - **🎯 Sincronía**: si una escena entra antes o después, la ajustas en pasos de 0.1 s.
   - **✨ Mejorar mi voz con IA**: al terminar de grabar, tu IA lee las mediciones de la toma (ruido, graves, claridad, eses, volumen) y decide los arreglos con las skills *Ingeniero de voz*, *Voz para redes* y *Voz natural*. Después compara el antes y el después, y corrige una vez si hace falta. Te dice qué cambió y puedes oír A/B o volver a la original.
     - El ruido lo quita **DeepFilterNet3 dentro del propio aparato**, gratis y sin subir tu voz. Si prefieres, elige **ElevenLabs** (gasta créditos de tu cuenta) o **tu PC**.
     - A la IA sólo le llegan las mediciones y el guion, nunca el audio. Si no responde, se aplican los criterios fijos de las skills y la app lo avisa.
     - La duración no cambia, así que las animaciones siguen sincronizadas.
   - La grabación original se conserva: comparas **A/B** y puedes volver a ella. El resultado es automático, así que escúchalo antes de usarlo.
4. **Video**: exporta un MP4 vertical de 1080×1920 a 30 fps, con tu voz y **🎵 música según el mood**: la IA escribe una partitura original (acordes, melodía, ritmo) y la app la toca, sin muestras ni canciones de terceros. Lo guarda o lo comparte directo a YouTube, Instagram, TikTok o Facebook.
5. **Publicar**: genera título, descripción, hashtags y un comentario fijado, con un texto distinto para cada red.
   - **Programación**: elige fecha, hora y redes; el teléfono te avisa con una notificación cuando toca publicar. Además hay un recordatorio diario opcional.
6. **Producción**: todos tus reels con su descripción y estado (**borrador, listo, programado, publicado**), con filtros. Abajo se listan los videos guardados en el teléfono.
7. **Canales**: agrega tu canal de YouTube (o pega títulos y vistas de cualquier red). La IA lo analiza con las skills: puntaje, fortalezas, debilidades, patrones ganadores, SEO, horario y frecuencia, e ideas concretas de reels que se crean con un toque.

**Todo se guarda en el celular**: proyectos, voz, fotos y videos. Puedes abrir un archivo del teléfono como fuente del guion y poner una foto de tu galería de fondo en cada escena.

**21 estilos de animación** en Cine 3D y Simple, con vista previa de tu propio reel en cada uno: Limpio, Letrero neón, Tipografía cinética, Cartel suizo, Líneas en B/N, Cómic, Pizarra de gis, Libreta a pluma, Crayón infantil, Papel recortado, Acuarela, Arcade 8 bits, Terminal, Synthwave, VHS, Retro años 70, Plano técnico, Bloques 3D, Cristal, Espacio y Microscopio. Cambiar de estilo no gasta IA.

**Dirección de cine**: cada escena ocurre en un escenario 3D (estudio, dentro del cuerpo, ciudad, laboratorio, naturaleza, mar, espacio o red de datos), los personajes actúan (laten, chocan, se multiplican, se rompen, se protegen…) y una cámara los filma con 10 tipos de toma y 8 cortes. La IA lo dirige con las skills «Dirección de cámara» y «Puesta en escena creativa»; sin IA también funciona. En *Escenas* puedes cambiar lugar, acción, tomas y corte, pulsar «🎲 Otra dirección» o volver a «Simple».

Elige entre cinco temas de color y tres niveles de potencia:
- **Rápida**: sin revisión.
- **Alta**: una revisión de dirección.
- **Máxima**: dos revisiones y más variantes del gancho.

**⚡ Máxima potencia** elige solo los modelos más fuertes que tenga tu servidor.

**✳ Agente Claude · Opus (fusion)** viene activado cuando el motor es FreeLLMAPI. Para el guion y el plan de escenas, varios modelos responden a la vez y un juez une lo mejor. Los dibujos, las correcciones y los reintentos usan un solo modelo fuerte. Si fusion falla, ReelForge sigue con el modelo más fuerte. Se apaga en Ajustes y no se usa con la potencia «Rápida».

## Skills profesionales integradas
Cada una se puede activar o desactivar en la pestaña **Skills**:

| Etapa | Skills |
| --- | --- |
| Guion | Guion viral, Retención, Ciencia verificable |
| Gancho | Ganchos virales, Variaciones A/B del gancho |
| Escenas | Escenas animadas (FreeLLMAPI) |
| Publicar | Publicar en redes, SEO para Shorts, Hashtags precisos, Comunidad y comentarios |

## Cuentas: cada usuario con su propio servidor
- Al registrarte con tu **correo**, la app crea automáticamente **tu servidor personal** compatible con OpenAI: una dirección (`https://reelforge-cloud.mdatosinfo.workers.dev/v1`) y una clave `rfk_…` única para ti.
- En **Ajustes › Mi servidor** lo alimentas con las claves gratis de los proveedores (Groq, Google AI Studio, Cerebras, OpenRouter…): cada uno tiene su botón «Obtener clave» y una guía con imágenes. Cada clave se comprueba antes de guardarse y se guarda cifrada.
- La dirección y la clave sirven también en cualquier otro programa compatible con OpenAI.
- Los datos del teléfono se cifran con AES-256-GCM. La llave se deriva de tu contraseña (PBKDF2, 310 000 iteraciones).

### Otras formas de conectar el motor
- **Con tu PC (FreeLLMAPI de ReelForge escritorio)**: en el escritorio abre **📱 Conectar celular**. En la app ve a **Ajustes › Conectar con mi PC** y escanea el QR, busca por Wi-Fi o escribe la dirección y el código de 6 dígitos. La app recibe sola la dirección y la clave.
- **IP y clave API**, en la app y en la [página web](https://humanx123.github.io/reelforge-mobile/): escribe la IP de tu PC y la clave de FreeLLMAPI. Las dos se copian en ReelForge de Windows › *📱 Conectar celular › Para la página web*. En la misma PC usa `127.0.0.1`.
  - En la web hace falta **Chrome o Edge 142 o más nuevo**: pregunta una vez si la página puede conectarse a tu red local, y hay que tocar *Permitir*. Safari y Firefox no dejan que una página https hable con tu PC.
  - También acepta un servidor propio o un túnel HTTPS (`cloudflared tunnel --url http://127.0.0.1:31415`).
- La app de Android habla por la capa HTTP nativa, así que no hace falta configurar CORS. En iPhone (PWA) el servidor debe permitir CORS desde `https://humanx123.github.io`.

## Voz con ElevenLabs
1. En [elevenlabs.io](https://elevenlabs.io/app/settings/api-keys) crea una API key con los permisos Text to Speech, Speech to Speech, Audio Isolation, Voices (lectura) y User (lectura).
2. En la app ve a **Ajustes › Voz con ElevenLabs**, pégala y elige la voz y el modelo (v3, Multilingual v2 o Flash v2.5).
3. En la pestaña **Voz** de tu reel toca **✨ Crear la voz**.

La clave se guarda cifrada en el teléfono y sólo se envía a ElevenLabs. Cada voz gasta créditos de tu cuenta, y con el plan gratuito ElevenLabs puede rechazar por API las voces de su biblioteca.

## Descargar
- **Android**: descarga el APK de [Releases](https://github.com/humanx123/reelforge-mobile/releases) y ábrelo. Android te pedirá permitir apps de esta fuente.
- **iPhone / iPad**:
  1. Abre <https://humanx123.github.io/reelforge-mobile/> en Safari.
  2. Toca **Compartir › Agregar a inicio**.
  - Para exportar video hace falta iOS 17 o más reciente.

## Créditos de la mejora de voz
La limpieza de ruido usa [DeepFilterNet3](https://github.com/Rikorose/DeepFilterNet) de Hendrik Schröter (MIT o Apache-2.0), compilado a WebAssembly (`src/voicelab/df.wasm`, modelo en `public/voz/dfn3.bin`) con los umbrales ajustados para no tocar una voz que ya viene limpia.

La IA local corre en la PC con la skill [voice-enhance](https://github.com/kajisho5/voice-enhance-skill) de kajisho5 (MIT) y [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet) de Hendrik Schröter (MIT o Apache-2.0). Necesita ReelForge escritorio 0.3.0 o posterior.

## Desarrollo
```bash
npm install
npm run dev        # http://localhost:5173 (con proxy /v1 → FreeLLMAPI local)
npm test
npm run build      # web estática en dist/
npm run android    # build + sincronizar el proyecto Android
cd cloud && npx wrangler deploy   # servidor personal (Cloudflare Worker + KV)
cd android && ./gradlew assembleRelease
```
- La firma del APK se lee de `~/.reelforge-mobile/keystore.properties`, o de la ruta que indique `RF_KEYSTORE_PROPS`. Nunca se guarda en el repositorio.
- `node termux/empaquetar.mjs --solo-comando` actualiza el comando `reelforge` dentro del paquete de Termux sin recompilar el servidor.
- Las ilustraciones, la música y el diseño son originales. La letra [Nunito](https://github.com/googlefonts/nunito) usa la licencia SIL OFL 1.1 (`src/nunito-OFL.txt`). Licencia MIT.
