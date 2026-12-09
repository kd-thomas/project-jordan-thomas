// Spanish for the notification and push text that JORDAN writes itself.
//
// Messages are written in English where they happen; here each known message
// shape has a Spanish version. Pieces inside a message (hazard categories,
// incident types, severities) use the app's own Spanish (apps/jordan/es.js).
// Names, jobsites and text that people typed are kept as written.
// Machine-drafted: have a native Spanish speaker who knows road work review it.

import { es } from "../../jordan/es.js";

const TEMPLATES = [
  // Hazards and corrective actions
  ["Happening now: Reported again: {category} at {site}", "Sucediendo ahora: reportado otra vez: {category} en {site}"],
  ["Happening now: {category} at {site}", "Sucediendo ahora: {category} en {site}"],
  ["Reported again: {category} at {site}", "Reportado otra vez: {category} en {site}"],
  ["Recurring risk: {category} at {site}", "Riesgo repetido: {category} en {site}"],
  ["{n} reports of this kind in the last 14 days. Review for a lasting fix.", "{n} reportes de este tipo en los últimos 14 días. Busque una solución duradera."],
  ["Overdue: {category} at {site}", "Vencido: {category} en {site}"],
  ["This corrective action passed its deadline and is not resolved.", "Esta acción correctiva pasó su fecha límite y no está resuelta."],
  ["Corrective action assigned to you: {category}", "Acción correctiva asignada a usted: {category}"],
  ["Due {time} UTC.", "Vence {time} UTC."],
  ["Your report was acknowledged: {category}", "Su reporte fue confirmado: {category}"],
  ["Your report was marked resolved: {category}", "Su reporte se marcó como resuelto: {category}"],
  ["Your report fix was verified: {category}", "Se verificó la corrección de su reporte: {category}"],
  ["Your report was reopened: {category}", "Su reporte se reabrió: {category}"],
  ["Your report was linked to an earlier one: {category}", "Su reporte se vinculó a uno anterior: {category}"],
  ["Someone reported the same hazard first. Updates continue on that report.", "Alguien reportó el mismo peligro primero. Las novedades siguen en ese reporte."],
  ["Open JORDAN to see the update.", "Abra JORDAN para ver la novedad."],
  ["Ready to verify: {category}", "Listo para verificar: {category}"],
  ["{name} mentioned you on {category}", "{name} lo mencionó en {category}"],
  ["Escalated: {category}", "Escalado: {category}"],
  ["Someone reported a hazard note", "Alguien reportó una nota de peligro"],
  ["Someone reported an announcement", "Alguien reportó un anuncio"],
  ["Review it in Moderation.", "Revíselo en Moderación."],
  // Alerts, emergencies, stop-work
  ["{n} not answering: {title}", "{n} sin responder: {title}"],
  ["No acknowledgment after {minutes} minutes from: {names}. Reach them by radio or in person.", "Sin confirmación después de {minutes} minutos de: {names}. Comuníquese por radio o en persona."],
  ["{name} is in charge of the emergency", "{name} está a cargo de la emergencia"],
  ["Route updates and questions to them.", "Envíele las novedades y preguntas."],
  ["Stop-work at {site}", "Paro de trabajo en {site}"],
  ["The stop-work you raised was lifted", "Se levantó el paro de trabajo que usted pidió"],
  ["You are in {area}", "Usted está en {area}"],
  ["Your phone shows you inside a restricted area. Check with your foreman before working here.", "Su teléfono indica que está dentro de un área restringida. Consulte con su capataz antes de trabajar aquí."],
  ["{name} entered {area}", "{name} entró a {area}"],
  ["Location sharing shows them inside a restricted area.", "La ubicación compartida indica que está dentro de un área restringida."],
  ["Supervisors decide whether work stops.", "Los supervisores deciden si se para el trabajo."],
  ["Check the weather screen.", "Revise la pantalla del clima."],
  // Crews, check-in, shifts
  ["You were added to {crew}", "Lo agregaron a {crew}"],
  ["Jobsite: {site}. Open JORDAN for the address, hours and assembly point.", "Obra: {site}. Abra JORDAN para ver la dirección, el horario y el punto de reunión."],
  ["Open JORDAN for details.", "Abra JORDAN para ver los detalles."],
  ["Check in at {site}", "Registre su llegada en {site}"],
  ["Your foreman has not seen your check-in today. Check in when you arrive, or tell them if you are out.", "Su capataz no ha visto su registro de llegada hoy. Regístrese al llegar o avísele si no va a ir."],
  ["{name} is out for a shift", "{name} faltará a un turno"],
  ["Reason: {reason}.", "Motivo: {reason}."],
  ["Open the schedule to assign a replacement.", "Abra el horario para asignar un reemplazo."],
  ["You were added to a shift at {site}", "Lo agregaron a un turno en {site}"],
  ["You are covering for someone who is out. Open JORDAN for the time and place.", "Usted cubre a alguien que falta. Abra JORDAN para ver la hora y el lugar."],
  ["Added to a shift", "Agregado a un turno"],
  ["Open JORDAN for the time and place.", "Abra JORDAN para ver la hora y el lugar."],
  ["Shift handoff for {site}", "Entrega de turno de {site}"],
  ["Read the handoff before your shift starts.", "Lea la entrega antes de que empiece su turno."],
  ["{n} not checked in at {site}", "{n} sin registrar llegada en {site}"],
  ["Shift started {minutes} minutes ago. Not checked in: {names}. Reach them by phone or radio.", "El turno empezó hace {minutes} minutos. Sin registrar llegada: {names}. Comuníquese por teléfono o radio."],
  ["{n} still checked in at {site}", "{n} siguen registrados en {site}"],
  ["The shift ended 30 minutes ago. Still checked in: {names}. Confirm everyone is off the site.", "El turno terminó hace 30 minutos. Siguen registrados: {names}. Confirme que todos salieron de la obra."],
  ["Check out of {site}", "Registre su salida de {site}"],
  ["Your shift ended. Check out in JORDAN so your foreman knows you are off the site.", "Su turno terminó. Registre su salida en JORDAN para que su capataz sepa que salió de la obra."],
  // Checklists, briefings, training, documents
  ["Failed inspection at {site}: {checklist}", "Inspección fallida en {site}: {checklist}"],
  ["{n} item failed: {items}. Corrective actions were opened.", "{n} punto falló: {items}. Se abrieron acciones correctivas."],
  ["{n} items failed: {items}. Corrective actions were opened.", "{n} puntos fallaron: {items}. Se abrieron acciones correctivas."],
  ["Approve: {checklist} at {site}", "Aprobar: {checklist} en {site}"],
  ["{name} finished it and it needs a supervisor's approval.", "{name} la terminó y necesita la aprobación de un supervisor."],
  ["Your checklist was approved", "Su lista de verificación fue aprobada"],
  ["Your checklist was rejected", "Su lista de verificación fue rechazada"],
  ["Checklists due at {site}", "Listas de verificación pendientes en {site}"],
  ["Not done yet for the next shift: {items}.", "Aún sin hacer para el próximo turno: {items}."],
  ["Sign today's briefing: {title}", "Firme la charla de hoy: {title}"],
  ["Read it and sign that you attended.", "Léala y firme que asistió."],
  ["Training assigned: {title}", "Capacitación asignada: {title}"],
  ["Read it in JORDAN and sign when done.", "Léala en JORDAN y firme al terminar."],
  ["Training overdue: {title}", "Capacitación vencida: {title}"],
  ["This training passed its due date.", "Esta capacitación pasó su fecha límite."],
  ["{holder}: {cert} has expired", "{holder}: {cert} venció"],
  ["{holder}: {cert} expires {date}", "{holder}: {cert} vence el {date}"],
  ["Renew it before this work is assigned again.", "Renuévela antes de que se asigne este trabajo otra vez."],
  ["Plan the renewal now.", "Planee la renovación ahora."],
  ["Safety bulletin: {title}", "Boletín de seguridad: {title}"],
  ["Read it and confirm in JORDAN.", "Léalo y confirme en JORDAN."],
  ["Open JORDAN to read it.", "Abra JORDAN para leerlo."],
  ["Read and confirm: {title}", "Lea y confirme: {title}"],
  ["A safety document needs your acknowledgment.", "Un documento de seguridad necesita su confirmación."],
  // Incidents
  ["{type} reported at {site}", "{type} reportado en {site}"],
  ["Open JORDAN to start the investigation.", "Abra JORDAN para iniciar la investigación."],
  // Company and admin
  ["{name}'s access ends soon", "El acceso de {name} termina pronto"],
  ["Ends {date}. Extend it in Team if they are staying on.", "Termina el {date}. Extiéndalo en Equipo si se queda."],
  ["{name} insurance has expired", "El seguro de {name} venció"],
  ["{name} insurance expires soon", "El seguro de {name} vence pronto"],
  ["On file until {date}.", "Registrado hasta el {date}."],
  ["A webhook stopped delivering", "Un webhook dejó de entregar"],
  ["JORDAN support replied", "El soporte de JORDAN respondió"],
  ["JORDAN weekly summary", "Resumen semanal de JORDAN"],
  ["Last 7 days: {a} hazard reports ({b} near misses), {c} incidents, {d} checklists ({e} failed). {f} corrective actions are past deadline.",
    "Últimos 7 días: {a} reportes de peligro ({b} casi accidentes), {c} incidentes, {d} listas de verificación ({e} fallidas). {f} acciones correctivas pasaron su fecha límite."],
  // Weather (kept last: the pattern is broad)
  ["{event} for {site}", "{event} para {site}"],
  // Push test
  ["JORDAN test", "Prueba de JORDAN"],
  ["Push notifications reach this phone.", "Las notificaciones llegan a este teléfono."],
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const COMPILED = TEMPLATES.map(([en, spanish]) => {
  const names = [];
  const pattern = en.split(/(\{[a-z]+\})/).map((part) => {
    const m = part.match(/^\{([a-z]+)\}$/);
    if (!m) return escape(part);
    names.push(m[1]);
    return "((?:(?!\\. [A-Z]).)+?)"; // A piece never runs across into the next sentence.
  }).join("");
  return { regex: new RegExp("^" + pattern + "$", "s"), names, spanish };
});

// Pieces such as categories come from the app's Spanish when it has them.
const piece = (value) => es[value] ?? value;

function one(text) {
  if (es[text]) return es[text];
  for (const { regex, names, spanish } of COMPILED) {
    const m = text.match(regex);
    if (!m) continue;
    let out = spanish;
    names.forEach((name, i) => { out = out.replaceAll("{" + name + "}", piece(m[i + 1])); });
    return out;
  }
  return null;
}

// Translates a whole message, or sentence by sentence when it was built from
// several. Anything unknown (for example what a person typed) stays as is.
export function localize(language, text) {
  if (language !== "es" || !text) return text;
  const whole = one(text);
  if (whole) return whole;
  const sentences = text.split(/(?<=\.)\s+(?=[A-Z0-9])/);
  if (sentences.length < 2) return text;
  return sentences.map((s) => one(s) ?? s).join(" ");
}

export const SPANISH_TEMPLATES = TEMPLATES.length;
