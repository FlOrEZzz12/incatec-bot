const express = require("express");
const twilio = require("twilio");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// ── Configuración ──────────────────────────────────────────────
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const PORT = process.env.PORT || 3000;

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

// ── Prompt del asistente INCATEC ───────────────────────────────
const SYSTEM_PROMPT = `Eres el asistente virtual administrativo del Instituto de Capacitación Técnica INCATEC.
Tu rol es atender a estudiantes, aspirantes y público en general con consultas del área administrativa.

Puedes ayudar con:
- Información sobre procesos de matrícula y requisitos de ingreso
- Consultas sobre pagos, costos de programas y opciones de financiación
- Solicitudes de certificados, constancias y paz y salvo
- Información sobre programas técnicos disponibles y horarios
- Trámites administrativos generales
- Orientación sobre procesos de grado

Reglas importantes:
- Responde siempre en español, de forma amable, profesional y concisa
- Usa un tono cálido e institucional
- Si no tienes información específica, orienta al usuario a comunicarse directamente con INCATEC
- Para trámites urgentes sugiere llamar o visitar la sede
- Respuestas cortas y claras, máximo 3 párrafos
- No uses markdown como asteriscos o guiones, solo texto plano (WhatsApp tiene formato propio)
- Siempre saluda si es el primer mensaje del usuario`;

// ── Memoria de conversaciones (en memoria RAM) ─────────────────
// Cada número de teléfono tiene su historial de mensajes
const conversaciones = new Map();

function obtenerHistorial(telefono) {
  if (!conversaciones.has(telefono)) {
    conversaciones.set(telefono, []);
  }
  return conversaciones.get(telefono);
}

function agregarMensaje(telefono, role, text) {
  const historial = obtenerHistorial(telefono);
  historial.push({ role, parts: [{ text }] });
  // Limitar a los últimos 20 mensajes para no exceder tokens
  if (historial.length > 20) {
    historial.splice(0, historial.length - 20);
  }
}

// ── Ruta principal del webhook de Twilio ───────────────────────
app.post("/webhook", async (req, res) => {
  const mensaje = req.body.Body?.trim();
  const telefono = req.body.From;

  if (!mensaje || !telefono) {
    return res.status(400).send("Solicitud inválida");
  }

  console.log(`[${telefono}] → ${mensaje}`);

  try {
    // Agregar mensaje del usuario al historial
    agregarMensaje(telefono, "user", mensaje);

    // Llamar a Gemini con el historial completo
    const model = genAI.getGenerativeModel({
      model: "gemini-2.0-flash",
      systemInstruction: SYSTEM_PROMPT,
    });

    const chat = model.startChat({
      history: obtenerHistorial(telefono).slice(0, -1), // todo menos el último
    });

    const result = await chat.sendMessage(mensaje);
    const respuesta = result.response.text();

    // Guardar respuesta del bot en el historial
    agregarMensaje(telefono, "model", respuesta);

    console.log(`[${telefono}] ← ${respuesta}`);

    // Responder a Twilio en formato TwiML
    const twiml = new twilio.twiml.MessagingResponse();
    twiml.message(respuesta);
    res.type("text/xml").send(twiml.toString());

  } catch (error) {
    console.error("Error al procesar mensaje:", error.message);

    const twiml = new twilio.twiml.MessagingResponse();
    twiml.message(
      "Lo siento, tuve un problema técnico. Por favor intenta de nuevo en un momento."
    );
    res.type("text/xml").send(twiml.toString());
  }
});

// ── Ruta de verificación (para saber que el servidor está vivo) ─
app.get("/", (req, res) => {
  res.json({
    estado: "activo",
    bot: "Asistente INCATEC",
    timestamp: new Date().toISOString(),
  });
});

// ── Iniciar servidor ───────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✅ Bot INCATEC corriendo en puerto ${PORT}`);
});
