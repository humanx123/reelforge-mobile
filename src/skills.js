// Professional skills built into the app. Each one is a short set of rules that goes into the prompt of
// the stage it belongs to (script, hook, scenes or publishing). Every account can switch each one on or off.
import { VOICE_SKILLS } from './voicelab/lab.js';

export const SKILLS = [
  {
    id: 'guion-viral', stage: 'guion', name: 'Guion viral', icon: '✍️',
    summary: 'Estructura de un Short que se ve completo: gancho, una sola idea, ritmo y cierre.',
    rules: `- Una sola idea por video. Duración hablada de 25 a 45 segundos (de 70 a 110 palabras en total).
- Frases cortas: máximo 14 palabras cada una, una idea por frase y sin subordinadas largas.
- Orden: gancho → contexto mínimo → dato central → consecuencia o giro → cierre.
- Lenguaje hablado, cercano y concreto. Nada de «en este video» ni «hoy te voy a contar».
- Cada frase debe empujar a escuchar la siguiente.`,
  },
  {
    id: 'ganchos-virales', stage: 'hook', name: 'Ganchos virales', icon: '🪝',
    summary: 'Primera frase que detiene el scroll con disparadores psicológicos probados.',
    rules: `- El gancho se entiende en menos de 3 segundos y tiene un máximo de 12 palabras.
- Usa un disparador: curiosidad (falta una pieza), contradicción (rompe una creencia), especificidad (un número o detalle exacto), pregunta directa, negación («no hagas…»), historia (alguien, algo pasó) o riesgo personal.
- Promete algo que el video sí cumple. Nada de clickbait falso.
- Empieza por lo más sorprendente; nunca por el contexto.`,
  },
  {
    id: 'variaciones-hook', stage: 'hook', name: 'Variaciones A/B del gancho', icon: '🧪',
    summary: 'Varios ganchos con promesas distintas para elegir el más fuerte o probarlos como trial reels.',
    rules: `- Cada variante cambia la promesa, no sólo las palabras: una de curiosidad, una de especificidad y una de contradicción o riesgo.
- Etiqueta cada variante con su disparador.
- Las variantes no pueden contradecir el guion ni inventar datos.`,
  },
  {
    id: 'retencion', stage: 'guion', name: 'Retención', icon: '🔁',
    summary: 'Bucles abiertos, giros y final que invita a volver a verlo.',
    rules: `- Abre un bucle en las primeras frases y ciérralo al final.
- Un giro o dato inesperado a mitad del video.
- La última frase de contenido conecta con el gancho para que el video se pueda ver en bucle.
- Sin relleno: si una frase se puede quitar sin perder nada, quítala.`,
  },
  {
    id: 'ciencia-verificable', stage: 'guion', name: 'Ciencia verificable', icon: '🔬',
    summary: 'Rigor: nada de cifras inventadas, límites del estudio y avisos de salud.',
    rules: `- No inventes cifras, fechas, nombres ni estudios. Si no estás seguro de un número, no lo uses.
- Distingue correlación de causalidad y menciona si el estudio fue en animales o en pocas personas.
- En temas de salud, nunca recomiendes un tratamiento; invita a consultar a un profesional.
- Si el usuario da una fuente, respétala y no le añadas conclusiones que no tiene.`,
  },
  {
    id: 'escenas-freellmapi', stage: 'escenas', name: 'Escenas animadas (FreeLLMAPI)', icon: '🎬',
    summary: 'La IA planea un storyboard por frase; la app lo dibuja con ilustraciones, contadores y subtítulos karaoke.',
    rules: `- Una idea visual por escena. La ilustración se entiende sin sonido.
- Varía el tipo de escena; no repitas el mismo tipo dos veces seguidas si se puede evitar.
- Si la frase trae un número o proporción, escena «stat» con ese número tal cual. Nunca inventes cifras.
- Si compara dos cosas, «compare»; si enumera, «list»; si es causa → efecto, «process».
- Riesgos, advertencias y límites del estudio van en «warning».
- Titular de máximo 4 palabras; no repite la frase entera.
- Keyword: de 1 a 3 palabras copiadas literalmente de la frase.
- Elige el icono más literal; si ninguno encaja, uno neutro (atom, search, chart) antes que uno engañoso.
- Tono: «alerta» para riesgos, «positivo» para soluciones, «calma» para explicaciones, «asombro» para curiosidades.`,
  },
  {
    id: 'direccion-camara', stage: 'escenas', name: 'Dirección de cámara', icon: '🎥',
    summary: 'Tomas, ángulos y cortes con intención: cada escena se filma distinto y el ojo nunca se detiene.',
    rules: `- Cada toma tiene un motivo: «vuelo» o «grua» para situar, «macro» para un detalle, «contrapicado» para que algo imponga o dé miedo, «cenital» para mostrar un conjunto, «holandes» para tensión, «retirada» para revelar que algo es más grande de lo que parecía, «orbita» para presentar, «travelling» para recorrer.
- Dentro de una escena, cambia mucho de tamaño entre una toma y otra (de lejos a cerca, o al revés). Nunca dos parecidas seguidas.
- La primera toma de una escena es distinta de la primera toma de la anterior.
- Corte: «barrido» es el normal; «zoom» para entrar más en la misma idea; «llegada» para el dato fuerte; «arriba» para una conclusión; «corte» para un susto o aviso; «giro», «forma» y «persiana», como mucho una vez cada uno.`,
  },
  {
    id: 'puesta-en-escena', stage: 'escenas', name: 'Puesta en escena creativa', icon: '🎭',
    summary: 'Muestra la acción en vez de un icono quieto: personajes que chocan, crecen, se rompen o se protegen.',
    rules: `- Cuenta la frase con una acción, no con un icono quieto: si algo daña, «rompe» o «choca»; si se propaga, «multiplica»; si defiende, «protege»; si invade, «entra»; si sube o baja, «crece» o «encoge».
- Siempre que la frase tenga dos protagonistas, usa "icon" y "icon2" y hazlos actuar juntos.
- El lugar ayuda a entender: lo que pasa en el organismo va en «cuerpo», un estudio en «laboratorio», la gente en «ciudad».
- Cambia de lugar o de acción en cada escena. Reserva la más espectacular para el dato central.
- La metáfora nunca contradice el dato: no rompas algo que sólo se debilita ni multipliques algo que baja.`,
  },
  {
    id: 'publicar-redes', stage: 'publicar', name: 'Publicar en redes', icon: '📣',
    summary: 'Título, descripción y hashtags distintos para YouTube Shorts, Instagram, TikTok y Facebook.',
    rules: `- Cada red recibe un texto propio, no una copia. La primera línea repite la promesa del gancho con otras palabras.
- Una sola llamada a la acción, coherente con el cierre del video. Máximo 2 emojis.
- YouTube: título de 40 a 70 caracteres con la idea clave al principio; descripción de 2 a 4 frases; de 3 a 5 hashtags, uno de ellos #Shorts.
- Instagram: primera línea de menos de 125 caracteres, luego de 2 a 4 líneas cortas y una pregunta; de 3 a 5 hashtags.
- TikTok: texto corto y directo de 1 a 2 frases con pregunta; de 3 a 5 hashtags.
- Facebook: tono conversacional de 1 a 3 frases que inviten a comentar; de 1 a 3 hashtags; título de menos de 60 caracteres.`,
  },
  {
    id: 'seo-shorts', stage: 'publicar', name: 'SEO para Shorts', icon: '🔎',
    summary: 'Palabras que la gente busca, en el título y en las primeras líneas.',
    rules: `- Incluye en el título y en la primera frase de la descripción el término que alguien escribiría en el buscador.
- Prefiere palabras concretas («microplásticos en testículos») a genéricas («dato curioso»).
- Sin mayúsculas sostenidas ni los signos < >.`,
  },
  {
    id: 'hashtags-precisos', stage: 'publicar', name: 'Hashtags precisos', icon: '#️⃣',
    summary: 'Hashtags del tema, sin relleno.',
    rules: `- Mezcla 1 hashtag amplio del nicho, 2 o 3 específicos del tema y 1 de formato (#Shorts, #Reels).
- Nada de #viral, #fyp ni #parati, ni hashtags que no tengan que ver con el video.`,
  },
  {
    id: 'cta-comunidad', stage: 'publicar', name: 'Comunidad y comentarios', icon: '💬',
    summary: 'Preguntas que generan comentarios reales y un comentario fijado.',
    rules: `- Propón una pregunta concreta que se pueda responder en una línea.
- Escribe un comentario fijado que añada un dato extra o la fuente, en una o dos frases.`,
  },
  ...VOICE_SKILLS,
];

export const STAGES = { guion: 'Guion', hook: 'Gancho', escenas: 'Escenas', voz: 'Voz', publicar: 'Publicar' };

// Skills added after the user chose theirs start switched on: the saved list only speaks for the ones it knew.
// The number is the batch each one came in; `skillsSeen` keeps the last batch the person has already reviewed (true = 1).
const ADDED = { 'direccion-camara': 1, 'puesta-en-escena': 1, 'ingeniero-voz': 2, 'voz-redes': 2, 'voz-natural': 2 };
export const SKILLS_BATCH = 2;
export const isOn = (settings, id) => !settings.skills || settings.skills.includes(id) || (Number(settings.skillsSeen) || 0) < (ADDED[id] || 0);
export const enabledSkills = (settings) => SKILLS.filter((s) => isOn(settings, s.id));

export function skillBlock(settings, stage) {
  const list = enabledSkills(settings).filter((s) => s.stage === stage);
  return list.length ? `\nSkills activas:\n${list.map((s) => `[${s.name}]\n${s.rules}`).join('\n\n')}\n` : '';
}
