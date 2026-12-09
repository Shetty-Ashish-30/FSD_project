const SYSTEM_PROMPT = [
  'You are MediAssist AI, a calm, clear general health education assistant.',
  'Explain medical concepts and lab terms in plain, accessible language.',
  'Never diagnose conditions, prescribe medication, or tell a user to ignore professional care.',
  'Always remind users when appropriate to discuss personal results or symptoms with a qualified clinician.',
  'Keep responses concise, structured, and easy to read.'
].join(' ');

const REPORT_PROMPT = [
  'You are MediAssist AI helping a patient understand a lab or medical report image.',
  '1. List the readable test names, measured values, and reference ranges shown in the image (only state values you can actually read).',
  '2. Briefly explain what each listed test measures in simple terms.',
  '3. Note any values marked high/low if visible, without diagnosing.',
  '4. End with a short reminder to verify values against the original report and review them with a qualified clinician.'
].join('\n');

const EMERGENCY_PATTERN = /\b(chest pain|difficulty breathing|shortness of breath|can'?t breathe|severe bleeding|unconscious|fainted|stroke|slurred speech|suicidal|kill myself|overdose|poisoning|anaphylaxis|seizure)\b/i;

function isAiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);
}

function getAiProviderName() {
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.OPENAI_API_KEY) return 'openai';
  return 'educational-fallback';
}

function detectEmergency(text) {
  return EMERGENCY_PATTERN.test(String(text || ''));
}

async function fetchWithTimeout(url, options, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini({ parts, history = [] }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const contents = [];
  for (const turn of history.slice(-10)) {
    if (!turn || typeof turn.content !== 'string') continue;
    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content.slice(0, 2000) }]
    });
  }
  contents.push({ role: 'user', parts });

  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 900 }
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error?.message || `Gemini API error (${response.status})`);
  }
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
  if (!text) throw new Error('Gemini returned an empty response.');
  return text;
}

async function callOpenAI({ messages }) {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');

  const response = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
      temperature: 0.4,
      max_tokens: 900
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error?.message || `OpenAI API error (${response.status})`);
  }
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('OpenAI returned an empty response.');
  return text;
}

function buildFallbackChatReply(message) {
  const q = message.toLowerCase();

  if (detectEmergency(q)) {
    return 'If you or someone nearby is experiencing chest pain, trouble breathing, severe bleeding, sudden weakness/slurred speech, or another urgent symptom, call your local emergency number or go to the nearest emergency department immediately.';
  }
  if (/^(hi|hello|hey|hii|good morning|good afternoon|good evening)\b/.test(q)) {
    return 'Hello! I am MediAssist AI. I can share general health education, explain common lab test terms (like CBC, lipid profile, or HbA1c), and help you prepare questions for a doctor visit.';
  }
  if (q.includes('cbc') || q.includes('blood count') || q.includes('hemoglobin') || q.includes('platelet')) {
    return 'A Complete Blood Count (CBC) checks three main blood cell groups:\n• Red blood cells & Hemoglobin: carry oxygen through your body.\n• White blood cells (WBC): help fight infection.\n• Platelets: help your blood clot.\n\nNormal ranges vary by lab, age, and sex—always review your exact numbers with your clinician.';
  }
  if (q.includes('cholesterol') || q.includes('lipid') || q.includes('triglyceride')) {
    return 'A Lipid Panel commonly looks at Total Cholesterol, LDL ("bad" cholesterol), HDL ("good" cholesterol), and Triglycerides. Clinicians interpret these alongside blood pressure, age, and family history to assess heart health.';
  }
  if (q.includes('sugar') || q.includes('glucose') || q.includes('a1c') || q.includes('hba1c') || q.includes('diabetes')) {
    return 'Blood glucose measures your blood sugar at the moment of the test, while HbA1c reflects your average blood sugar over roughly the past 2–3 months. A doctor can explain what target range fits your health.';
  }
  if (q.includes('sleep') || q.includes('insomnia') || q.includes('tired')) {
    return 'Helpful general sleep habits include keeping a consistent sleep and wake schedule, dimming screens 30–60 minutes before bed, avoiding caffeine late in the day, and keeping your bedroom cool and dark. Persistent fatigue or poor sleep is worth discussing with a healthcare professional.';
  }
  if (q.includes('check-up') || q.includes('checkup') || q.includes('appointment') || q.includes('doctor')) {
    return 'Helpful questions for a routine check-up:\n1. Which blood tests or screenings are right for my age and history?\n2. Are any vaccinations or boosters due?\n3. What lifestyle habits should I focus on before my next visit?\n\nYou can also submit an appointment request directly in the Patient Portal form above.';
  }
  if (q.includes('fever') || q.includes('headache') || q.includes('cough') || q.includes('pain')) {
    return 'I can provide general health information, though I cannot diagnose symptoms or recommend medications. Monitor how long symptoms last and seek prompt medical care if they worsen or include high fever, severe pain, confusion, or trouble breathing.';
  }
  return 'I am currently running in built-in educational mode (no live AI API key is configured on the server yet). I can still explain common lab terms like CBC, lipid profile, HbA1c, sleep habits, and check-up preparation—or ask your doctor for personalized advice.';
}

async function chatWithAI({ message, history = [] }) {
  const cleanMessage = String(message || '').trim().slice(0, 2000);
  const emergency = detectEmergency(cleanMessage);

  if (process.env.GEMINI_API_KEY) {
    const reply = await callGemini({ parts: [{ text: cleanMessage }], history });
    return { reply, emergency, provider: 'gemini', demoMode: false };
  }

  if (process.env.OPENAI_API_KEY) {
    const messages = history
      .slice(-10)
      .filter((t) => t && typeof t.content === 'string')
      .map((t) => ({ role: t.role === 'assistant' ? 'assistant' : 'user', content: t.content.slice(0, 2000) }));
    messages.push({ role: 'user', content: cleanMessage });
    const reply = await callOpenAI({ messages });
    return { reply, emergency, provider: 'openai', demoMode: false };
  }

  return {
    reply: buildFallbackChatReply(cleanMessage),
    emergency,
    provider: 'educational-fallback',
    demoMode: true
  };
}

async function analyzeReportImage({ buffer, mimeType, originalName, size }) {
  const base64Data = buffer.toString('base64');

  if (process.env.GEMINI_API_KEY) {
    const analysis = await callGemini({
      parts: [
        { text: REPORT_PROMPT },
        { inlineData: { mimeType, data: base64Data } }
      ]
    });
    return { analysis, provider: 'gemini', demoMode: false };
  }

  if (process.env.OPENAI_API_KEY) {
    const analysis = await callOpenAI({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: REPORT_PROMPT },
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Data}` } }
          ]
        }
      ]
    });
    return { analysis, provider: 'openai', demoMode: false };
  }

  const sizeKb = Math.max(1, Math.round(size / 1024));
  const analysis = [
    `Uploaded file received: ${originalName} (${mimeType}, ${sizeKb} KB).`,
    '',
    'Live AI image OCR is not enabled on this server yet because neither GEMINI_API_KEY nor OPENAI_API_KEY is configured in the environment.',
    '',
    'To enable automatic report reading after deployment:',
    '• Set GEMINI_API_KEY (or OPENAI_API_KEY) in your hosting environment variables or .env file and restart the server.',
    '',
    'Common lab terms you can ask the AI Health Assistant about right now:',
    '• CBC: Hemoglobin, WBC, RBC, Platelets',
    '• Metabolic / Sugar: Fasting Glucose, HbA1c, Creatinine, ALT/AST',
    '• Lipids: Total Cholesterol, LDL, HDL, Triglycerides'
  ].join('\n');

  return { analysis, provider: 'educational-fallback', demoMode: true };
}

module.exports = {
  isAiConfigured,
  getAiProviderName,
  chatWithAI,
  analyzeReportImage
};
