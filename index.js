const express = require("express");
const twilio = require("twilio");

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

const HF_API_KEY = process.env.HF_API_KEY;
const PORT = process.env.PORT || 3000;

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
- No uses markdown como asteriscos o guiones, solo texto plano
- Siempre saluda si es el primer mensaje del usuario`;

const conversaciones = new Map();

function obtenerHistorial(telefono) {
  if (!conversaciones.has(telefono)) {
    conversaciones.set(telefono, []);
  }
  return conversaciones.get(telefono);
}

function agregarMensaje(telefono, role, content) {
  const historial = obtenerHistorial(telefono);
  historial.push({ role, content });
  if (historial.length > 20) {
    historial.splice(0, historial.length - 20);
  }
}

async function preguntarIA(telefono, mensaje) {
  const historial = obtenerHistorial(telefono);

  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...historial,
    { role: "user", content: mensaje }
  ];

  const response = await fetch(
    "https://api-inference.huggingface.co/models/mistralai/Mistral-7B-Instruct-v0.3/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${HF_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "mistralai/Mistral-7B-Instruct-v0.3",
        messages: messages,
        max_tokens: 500,
        temperature: 0.7
      })
    }
  );

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`HuggingFace error: ${err}`);
  }

  const data = await response.json();
  return data.choices[0].message.content.trim();
}

app.post("/webhook", async (req, res) => {
  const mensaje = req.body.Body?.trim();
  const telefono = req.body.From;

  if (!mensaje || !telefono) {
    return res.status(400).send("Solicitud inválida");
  }

  console.log(`[${telefono}] → ${mensaje}`);

  try {
    const respuesta = await preguntarIA(telefono, mensaje);
    agregarMensaje(telefono, "user", mensaje);
    agregarMensaje(telefono, "assistant", respuesta);

    console.log(`[${telefono}] ← ${respuesta}`);

    const twiml = new twilio.twiml.MessagingResponse();
    twiml.message(respuesta);
    res.type("text/xml").send(twiml.toString());

  } catch (error) {
    console.error("Error al procesar mensaje:", error.message);
    const twiml = new twilio.twiml.MessagingResponse();
    twiml.message("Lo siento, tuve un problema técnico. Por favor intenta de nuevo en un momento.");
    res.type("text/xml").send(twiml.toString());
  }
});

app.get("/", (req, res) => {
  res.json({
    estado: "activo",
    bot: "Asistente INCATEC",
    timestamp: new Date().toISOString()
  });
});

app.listen(PORT, () => {
  console.log(`✅ Bot INCATEC corriendo en puerto ${PORT}`);
});
