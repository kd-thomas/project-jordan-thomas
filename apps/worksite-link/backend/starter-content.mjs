// Starter checklists and toolbox talks a new company gets on first use.
// They are general road-work practice, not a company's procedures: each
// one says so, and a company can edit, replace or archive them.

const pf = (id, text, extra = {}) => ({ id, text, type: "pfna", required: true, ...extra });

export const STARTER_NOTE = "Starter content from JORDAN. Have your safety lead review it against your own procedures and traffic-control plan before you rely on it.";

export const STARTER_CHECKLISTS = [
  {
    name: "Daily pre-shift check", kind: "pre_shift", requiredDaily: true, requiresApproval: false,
    items: [
      pf("briefing", "Everyone on the crew attended today's briefing"),
      pf("hivis", "High-visibility apparel worn by everyone, of the class your plan requires"),
      pf("ppe", "Hard hats, safety footwear and eye protection in use"),
      pf("tcp", "Traffic control matches the approved traffic-control plan"),
      pf("devices", "Signs, cones and drums are in place, upright and visible"),
      { id: "flaggers", text: "Are flaggers working today?", type: "yesno", required: true },
      pf("flagger_escape", "Each flagger station has stop/slow paddles and an escape route", { showIf: { id: "flaggers", equals: "yes" } }),
      pf("contacts", "Emergency contacts and the route to the nearest hospital are confirmed"),
      pf("assembly", "The crew knows the assembly point"),
      pf("firstaid", "First aid kit and fire extinguisher are on site"),
      { id: "notes", text: "Anything else the crew should know", type: "text", required: false },
    ],
  },
  {
    name: "Jobsite opening check", kind: "opening", requiredDaily: false, requiresApproval: true,
    items: [
      pf("advance", "Advance warning signs installed in order and at the spacing in the plan"),
      pf("taper", "Taper and channelizing devices are in place"),
      pf("buffer", "Buffer space is clear of equipment, vehicles and materials"),
      pf("access", "Work-vehicle entry and exit points are marked"),
      { id: "night", text: "Is this a night shift?", type: "yesno", required: true },
      pf("lighting", "Work lighting is adequate and not aimed at drivers", { showIf: { id: "night", equals: "yes" } }),
      pf("drive", "Someone drove through the setup to check it from the driver's view"),
      { id: "notes", text: "Notes", type: "text", required: false },
    ],
  },
  {
    name: "Traffic-control inspection", kind: "traffic_control", requiredDaily: false, requiresApproval: false,
    items: [
      pf("legible", "Signs are legible, clean, correct and undamaged"),
      pf("position", "Devices are in position, not knocked over or moved"),
      pf("boards", "Arrow boards and message boards work and show the right message"),
      pf("spacing", "Taper length and device spacing match the plan"),
      pf("conflict", "No old signs or markings conflict with the current setup"),
      { id: "night", text: "Is this a night inspection?", type: "yesno", required: true },
      pf("retro", "Signs and devices reflect well at night", { showIf: { id: "night", equals: "yes" } }),
      { id: "notes", text: "Notes", type: "text", required: false },
    ],
  },
  {
    name: "Barrier inspection", kind: "barrier", requiredDaily: false, requiresApproval: false,
    items: [
      pf("connected", "Barrier sections are connected and pinned"),
      pf("damage", "No damaged, displaced or missing sections, and no gaps"),
      pf("ends", "End treatments and crash cushions are in place and undamaged"),
      pf("deflection", "Space behind the barrier is clear of workers and materials"),
      { id: "tma", text: "Is a truck-mounted attenuator in use?", type: "yesno", required: true },
      pf("tma_ok", "The attenuator is positioned and working", { showIf: { id: "tma", equals: "yes" } }),
      { id: "notes", text: "Notes", type: "text", required: false },
    ],
  },
  {
    name: "PPE inspection", kind: "ppe", requiredDaily: false, requiresApproval: false,
    items: [
      pf("class", "High-visibility garment class fits the conditions (day or night)"),
      pf("condition", "Garments are clean, bright and not torn"),
      pf("hardhat", "Hard hats are in good condition"),
      pf("other", "Safety footwear, gloves, and eye and hearing protection are available"),
      pf("weather", "Heat, cold or rain gear suits today's weather"),
      { id: "notes", text: "Notes", type: "text", required: false },
    ],
  },
  {
    name: "Equipment inspection", kind: "equipment", requiredDaily: false, requiresApproval: false,
    items: [
      { id: "unit", text: "Equipment or unit number", type: "text", required: true },
      pf("walk", "Walk-around done: no leaks or visible damage"),
      pf("alarm", "Backup alarm and lights work"),
      pf("mirrors", "Mirrors and cameras are clean and adjusted"),
      pf("controls", "Brakes, horn and seat belt work"),
      pf("spotter", "A spotter is assigned for backing inside the work zone"),
      { id: "notes", text: "Defects or notes", type: "text", required: false },
    ],
  },
  {
    name: "End-of-shift check", kind: "end_shift", requiredDaily: false, requiresApproval: false,
    items: [
      pf("accounted", "Everyone on the crew is accounted for"),
      pf("hazards", "Open hazards are reported in JORDAN"),
      pf("tcp", "Traffic control is removed or left in the approved overnight setup"),
      pf("parked", "Equipment is parked out of the traffic path and secured"),
      { id: "next", text: "Notes for the next shift", type: "text", required: false },
    ],
  },
];

export const STARTER_TALKS = [
  {
    topic: "struck_by", title: "Struck-by hazards in the work zone",
    body: "Moving vehicles, inside and outside the work zone, are a leading danger for road crews.\n\n" +
      "- Know where the traffic is. Face it when you can, and never turn your back on it for long.\n" +
      "- Stay inside the protected area. Do not step into an open lane to grab a cone or a tool.\n" +
      "- Keep the buffer space empty. It is there to give an errant vehicle room to stop.\n" +
      "- Agree on a warning signal with your crew, and an escape route from where you are working.\n" +
      "- Report every intrusion and near miss in JORDAN, even when nobody was hurt. Patterns are how fixes happen.\n\n" +
      "Talk it over: Where would you go if a vehicle came through the taper right now?",
  },
  {
    topic: "backing", title: "Working around backing equipment",
    body: "Backing equipment inside the work zone causes many serious injuries, often to people on the same crew.\n\n" +
      "- Use a spotter when backing. The driver stops if they lose sight of the spotter.\n" +
      "- Agree on hand signals before the shift starts.\n" +
      "- Never walk behind a vehicle that is running. Make eye contact with the operator first.\n" +
      "- Plan the work so backing is kept to a minimum.\n" +
      "- Check that backup alarms and cameras work at the start of every shift.\n\n" +
      "Talk it over: Where on today's site will equipment back up, and who is spotting?",
  },
  {
    topic: "heat", title: "Heat illness: water, rest, shade",
    body: "Heat illness can come on fast on hot pavement, and it can kill.\n\n" +
      "- Drink water often, before you feel thirsty.\n" +
      "- Take breaks in the shade, more often as the heat rises.\n" +
      "- New and returning workers need time to get used to the heat.\n" +
      "- Know the signs: heavy sweating, dizziness, headache, cramps, confusion.\n" +
      "- Confusion, fainting or hot dry skin is an emergency. Call 911 and cool the person right away.\n\n" +
      "Talk it over: Where is the water and shade today, and who checks on whom?",
  },
  {
    topic: "flagging", title: "Flagger safety",
    body: "Flaggers stand closest to traffic. Their setup has to protect them.\n\n" +
      "- Flaggers need training, high-visibility apparel and a stop/slow paddle.\n" +
      "- Stand on the shoulder, visible to drivers from a distance, never in the open lane.\n" +
      "- Have an escape route and keep it clear.\n" +
      "- Advance warning signs must tell drivers a flagger is ahead.\n" +
      "- Rotate flaggers so they stay alert, and stop if a driver ignores the paddle. Report it.\n\n" +
      "Talk it over: What is each flagger's escape route today?",
  },
  {
    topic: "night", title: "Night work visibility",
    body: "At night drivers see less, and some are tired or impaired.\n\n" +
      "- Wear the high-visibility class your plan requires for night work.\n" +
      "- Light the work area without glaring into drivers' eyes.\n" +
      "- Check that signs and devices reflect well before work starts.\n" +
      "- Stay alert to drivers drifting toward the lights.\n" +
      "- Keep extra space between you and the traffic when you can.\n\n" +
      "Talk it over: What changes about our setup tonight compared with a day shift?",
  },
  {
    topic: "stop_work", title: "Stop-work authority: anyone can call it",
    body: "Anyone on this crew can stop work when something looks unsafe, with no penalty.\n\n" +
      "- If you see a hazard that could hurt someone, call stop, and use Stop work in JORDAN so everyone is told.\n" +
      "- Work restarts only when a supervisor has checked the problem and lifted the stop.\n" +
      "- A stop that turns out to be unneeded is still the right call.\n" +
      "- JORDAN does not replace your barriers, traffic control or emergency procedures. It helps you tell people faster.\n\n" +
      "Talk it over: What would make you call stop today?",
  },
];

// Spanish versions of the starter talks. Machine-drafted: have a native
// Spanish speaker who knows road work review them before release.
export const STARTER_NOTE_ES = "Contenido inicial de JORDAN. Pida a su responsable de seguridad que lo revise con sus propios procedimientos y su plan de control de tráfico antes de confiar en él.";

export const STARTER_TALKS_ES = [
  {
    topic: "struck_by_es", title: "Peligro de ser golpeado en la zona de trabajo",
    body: "Los vehículos en movimiento, dentro y fuera de la zona de trabajo, son uno de los mayores peligros para las cuadrillas de carretera.\n\n" +
      "- Sepa dónde está el tráfico. Mírelo de frente cuando pueda y nunca le dé la espalda por mucho tiempo.\n" +
      "- Quédese dentro del área protegida. No entre a un carril abierto para recoger un cono o una herramienta.\n" +
      "- Mantenga vacío el espacio de amortiguación. Está ahí para que un vehículo descontrolado tenga lugar para detenerse.\n" +
      "- Acuerde con su equipo una señal de aviso y una ruta de escape desde donde trabaja.\n" +
      "- Reporte en JORDAN cada intrusión y cada casi accidente, aunque nadie se lastime. Los patrones son los que llevan a soluciones.\n\n" +
      "Conversen: ¿A dónde iría si un vehículo entrara ahora mismo por la transición?",
  },
  {
    topic: "backing_es", title: "Trabajar cerca de equipo en reversa",
    body: "El equipo que retrocede dentro de la zona de trabajo causa muchas lesiones graves, a menudo a personas del mismo equipo.\n\n" +
      "- Use un señalero al retroceder. El operador se detiene si pierde de vista al señalero.\n" +
      "- Acuerden las señales de mano antes de empezar el turno.\n" +
      "- Nunca camine detrás de un vehículo encendido. Primero haga contacto visual con el operador.\n" +
      "- Planee el trabajo para retroceder lo menos posible.\n" +
      "- Revise que las alarmas y cámaras de reversa funcionen al inicio de cada turno.\n\n" +
      "Conversen: ¿En qué parte del sitio de hoy va a retroceder el equipo, y quién hace de señalero?",
  },
  {
    topic: "heat_es", title: "Enfermedad por calor: agua, descanso, sombra",
    body: "La enfermedad por calor puede llegar rápido sobre el pavimento caliente, y puede matar.\n\n" +
      "- Tome agua seguido, antes de sentir sed.\n" +
      "- Descanse a la sombra, más seguido mientras sube el calor.\n" +
      "- Los trabajadores nuevos y los que regresan necesitan tiempo para acostumbrarse al calor.\n" +
      "- Conozca las señales: sudor abundante, mareo, dolor de cabeza, calambres, confusión.\n" +
      "- La confusión, el desmayo o la piel caliente y seca son una emergencia. Llame al 911 y enfríe a la persona de inmediato.\n\n" +
      "Conversen: ¿Dónde están hoy el agua y la sombra, y quién cuida a quién?",
  },
  {
    topic: "flagging_es", title: "Seguridad del banderero",
    body: "Los banderos están más cerca del tráfico que nadie. Su instalación tiene que protegerlos.\n\n" +
      "- Los banderos necesitan capacitación, ropa de alta visibilidad y una paleta de alto/despacio.\n" +
      "- Párese en el acotamiento, visible para los conductores desde lejos, nunca en el carril abierto.\n" +
      "- Tenga una ruta de escape y manténgala libre.\n" +
      "- Las señales de aviso previo deben decir a los conductores que hay un banderero adelante.\n" +
      "- Rote a los banderos para que sigan alerta, y deténgase si un conductor ignora la paleta. Repórtelo.\n\n" +
      "Conversen: ¿Cuál es la ruta de escape de cada banderero hoy?",
  },
  {
    topic: "night_es", title: "Visibilidad en el trabajo nocturno",
    body: "De noche los conductores ven menos, y algunos están cansados o bajo los efectos de algo.\n\n" +
      "- Use la clase de alta visibilidad que su plan exige para el trabajo nocturno.\n" +
      "- Ilumine el área de trabajo sin deslumbrar a los conductores.\n" +
      "- Revise que las señales y los dispositivos reflejen bien antes de empezar.\n" +
      "- Esté atento a conductores que se desvían hacia las luces.\n" +
      "- Deje más espacio entre usted y el tráfico cuando pueda.\n\n" +
      "Conversen: ¿Qué cambia en nuestra instalación esta noche comparado con un turno de día?",
  },
  {
    topic: "stop_work_es", title: "Autoridad para parar el trabajo: cualquiera puede hacerlo",
    body: "Cualquiera en este equipo puede parar el trabajo si algo se ve inseguro, sin castigo.\n\n" +
      "- Si ve un peligro que podría lastimar a alguien, pida parar y use Parar el trabajo en JORDAN para que todos se enteren.\n" +
      "- El trabajo vuelve a empezar solo cuando un supervisor revisó el problema y levantó el paro.\n" +
      "- Un paro que al final no hacía falta sigue siendo la decisión correcta.\n" +
      "- JORDAN no reemplaza sus barreras, el control de tráfico ni los procedimientos de emergencia. Le ayuda a avisar más rápido.\n\n" +
      "Conversen: ¿Qué le haría pedir un paro hoy?",
  },
];
