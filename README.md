# ReelForge Móvil

Crea Shorts y Reels animados desde el celular (Android o iPhone), con **tu propio FreeLLMAPI** como motor de IA.
Es la versión móvil de [ReelForge](https://github.com/humanx123/reelforge).

## Qué hace
1. **Guion**: a partir de un tema, y opcionalmente una fuente o tus notas.
   - Con **variaciones A/B del gancho**, para elegir el más fuerte o probarlos como trial reels.
2. **Escenas**: la IA planea una escena por frase.
   - La app las dibuja con ilustraciones que se trazan solas, contadores, comparaciones con barras, listas, procesos, avisos y un botón final con tu cuenta.
   - Los subtítulos son karaoke y pintan en color las palabras clave.
3. **Voz**: grabas tu voz con un teleprompter. Las escenas y los subtítulos siguen el ritmo de tu grabación.
4. **Video**: exporta un MP4 vertical de 1080×1920 a 30 fps, con tu voz y una música ambiental original. Lo guarda o lo comparte directo a YouTube, Instagram, TikTok o Facebook.
5. **Publicar**: genera título, descripción, hashtags y un comentario fijado, con un texto distinto para cada red.

Elige entre cinco estilos de color y tres niveles de potencia:
- **Rápida**: sin revisión.
- **Alta**: una revisión de dirección.
- **Máxima**: dos revisiones y más variantes del gancho.

**⚡ Máxima potencia** elige solo los modelos más fuertes que tenga tu servidor.

## Skills profesionales integradas
Cada una se puede activar o desactivar en la pestaña **Skills**:

| Etapa | Skills |
| --- | --- |
| Guion | Guion viral, Retención, Ciencia verificable |
| Gancho | Ganchos virales, Variaciones A/B del gancho |
| Escenas | Escenas animadas (FreeLLMAPI) |
| Publicar | Publicar en redes, SEO para Shorts, Hashtags precisos, Comunidad y comentarios |

## Cuentas: cada usuario con su motor
- Cada persona crea su cuenta en el teléfono y pone **su propia dirección (IP o dominio) y su clave de FreeLLMAPI**.
- Las claves de los proveedores (Groq, Gemini, Cerebras…) se agregan en el panel de su FreeLLMAPI.
- Los datos de cada cuenta se cifran con AES-256-GCM. La llave se deriva de su contraseña (PBKDF2, 310 000 iteraciones).
- No hay servidor de ReelForge: nada sale del teléfono salvo las consultas a tu propio FreeLLMAPI.

### Conectar FreeLLMAPI
- **En tu PC, misma Wi-Fi**:
  1. Pon FreeLLMAPI a escuchar en la red.
  2. Escribe la IP del PC en la app, por ejemplo `192.168.1.50:31415`. Sin puerto se usa el 31415.
- **Desde cualquier lugar**: publícalo con un túnel HTTPS (Cloudflare Tunnel o Tailscale Funnel) o instálalo en un servidor propio, y escribe `https://tu-dominio/v1`.
- La app de Android habla con el servidor por la capa HTTP nativa, así que no hace falta configurar CORS.
- En iPhone (PWA en Safari) el servidor debe permitir CORS desde `https://humanx123.github.io`.

## Descargar
- **Android**: descarga el APK de [Releases](https://github.com/humanx123/reelforge-mobile/releases) y ábrelo. Android te pedirá permitir apps de esta fuente.
- **iPhone / iPad**:
  1. Abre <https://humanx123.github.io/reelforge-mobile/> en Safari.
  2. Toca **Compartir › Agregar a inicio**.
  - Para exportar video hace falta iOS 17 o más reciente.

## Desarrollo
```bash
npm install
npm run dev        # http://localhost:5173 (con proxy /v1 → FreeLLMAPI local)
npm test
npm run build      # web estática en dist/
npm run android    # build + sincronizar el proyecto Android
cd android && ./gradlew assembleRelease
```
- La firma del APK se lee de `~/.reelforge-mobile/keystore.properties`, o de la ruta que indique `RF_KEYSTORE_PROPS`. Nunca se guarda en el repositorio.
- Las ilustraciones, la música y el diseño son originales. Licencia MIT.
