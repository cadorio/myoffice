'use strict';

// MyOffice Calendário: eventos com vista de mês, semana, dia e agenda; calendários com cores,
// repetições, lembretes e importação/exportação iCalendar (.ics, o formato do Outlook, do Google
// Calendar e do calendário da Apple). Funciona sem Internet; o ficheiro .mocal fica no computador.
(function () {
  const MO = window.MO;
  const { h } = MO;
  const MAX_EVENTS = 20000;
  const COLORS = ['#d9533a', '#2563a8', '#17806a', '#8e44ad', '#e0a100', '#c62828', '#2f8fa8', '#567c5e'];
  const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
  const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const REPEAT = { none: 'Não se repete', daily: 'Todos os dias', weekdays: 'Dias úteis (seg. a sex.)', weekly: 'Todas as semanas', monthly: 'Todos os meses', yearly: 'Todos os anos' };
  const REMIND = { '': 'Sem lembrete', 0: 'À hora do evento', 5: '5 minutos antes', 15: '15 minutos antes', 30: '30 minutos antes', 60: '1 hora antes', 1440: '1 dia antes' };

  let ctx, root, gridEl, titleEl, sideEl, statusEl;
  let cal = null;
  let view = 'month';
  let cursor = today();
  let viewButtons = {};
  let reminded = new Set();
  let seq = 0;
  const uid = () => 'e' + Date.now().toString(36) + (seq++).toString(36);

  // ---------- Datas (hora local, sem fusos: "2026-03-14T09:30") ----------

  function today() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const stamp = (d) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  function parse(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(String(s || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null;
  }
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const weekStart = (d) => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -((d.getDay() + 6) % 7));
  const timeText = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const dayText = (d) => `${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`;

  // ---------- Modelo ----------

  function blank() {
    return { calendars: [{ id: 'c1', name: 'Pessoal', color: COLORS[0], visible: true }, { id: 'c2', name: 'Trabalho', color: COLORS[1], visible: true }], events: [] };
  }

  function cleanEvent(e, calIds) {
    if (!e || typeof e !== 'object') return null;
    const start = parse(e.start);
    let end = parse(e.end) || start;
    if (!start) return null;
    if (end < start) end = start;
    const rep = Object.hasOwn(REPEAT, e.repeat) ? e.repeat : 'none';
    return {
      id: typeof e.id === 'string' && e.id.length < 200 ? e.id : uid(),
      title: String(e.title || '').slice(0, 300) || 'Sem título',
      start: e.allDay ? ymd(start) : stamp(start),
      end: e.allDay ? ymd(end) : stamp(end),
      allDay: Boolean(e.allDay),
      location: String(e.location || '').slice(0, 300),
      notes: String(e.notes || '').slice(0, 20000),
      cal: calIds.includes(e.cal) ? e.cal : calIds[0],
      repeat: rep,
      until: rep !== 'none' && parse(e.until) ? ymd(parse(e.until)) : '',
      count: rep !== 'none' && Number.isInteger(e.count) && e.count > 0 ? Math.min(e.count, 5000) : 0,
      interval: rep !== 'none' && Number.isInteger(e.interval) && e.interval > 1 ? Math.min(e.interval, 99) : 1,
      remind: e.remind === '' || e.remind == null || !Object.hasOwn(REMIND, String(e.remind)) ? '' : Number(e.remind),
      skip: Array.isArray(e.skip) ? e.skip.filter((x) => parse(x)).slice(0, 1000) : []
    };
  }

  function cleanCal(data) {
    const calendars = (Array.isArray(data.calendars) ? data.calendars : []).slice(0, 50)
      .filter((c) => c && typeof c.id === 'string')
      .map((c, i) => ({ id: c.id.slice(0, 50), name: String(c.name || 'Calendário').slice(0, 80), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : COLORS[i % COLORS.length], visible: c.visible !== false }));
    if (!calendars.length) calendars.push(...blank().calendars);
    const ids = calendars.map((c) => c.id);
    const events = (Array.isArray(data.events) ? data.events : []).slice(0, MAX_EVENTS).map((e) => cleanEvent(e, ids)).filter(Boolean);
    return { calendars, events };
  }

  const calOf = (e) => cal.calendars.find((c) => c.id === e.cal) || cal.calendars[0];

  // Ocorrências de um evento entre from (inclusive) e to (exclusive).
  function occurrences(e, from, to) {
    const s = parse(e.start);
    const en = parse(e.end) || s;
    const len = (e.allDay ? addDays(en, 1) : en) - s;
    const out = [];
    const push = (d) => {
      const ee = new Date(d.getTime() + len);
      if (ee > from && d < to && !e.skip.includes(e.allDay ? ymd(d) : stamp(d))) out.push({ ev: e, start: d, end: ee });
    };
    if (e.repeat === 'none') { push(s); return out; }
    const until = e.until ? addDays(parse(e.until), 1) : null;
    const step = e.interval || 1;
    let n = 0;
    for (let i = 0; i < 100000; i++) {
      let d;
      if (e.repeat === 'daily' || e.repeat === 'weekdays') d = addDays(s, i * (e.repeat === 'daily' ? step : 1));
      else if (e.repeat === 'weekly') d = addDays(s, i * 7 * step);
      else if (e.repeat === 'monthly') { d = new Date(s.getFullYear(), s.getMonth() + i * step, s.getDate(), s.getHours(), s.getMinutes()); if (d.getDate() !== s.getDate()) continue; }
      else d = new Date(s.getFullYear() + i * step, s.getMonth(), s.getDate(), s.getHours(), s.getMinutes());
      if (e.repeat === 'weekdays' && (d.getDay() === 0 || d.getDay() === 6)) continue;
      if (until && d >= until) break;
      if (e.count && n >= e.count) break;
      n++;
      if (d >= to) break;
      push(d);
    }
    return out;
  }

  function between(from, to) {
    const visible = new Set(cal.calendars.filter((c) => c.visible).map((c) => c.id));
    return cal.events.filter((e) => visible.has(e.cal)).flatMap((e) => occurrences(e, from, to))
      .sort((a, b) => a.start - b.start || Number(b.ev.allDay) - Number(a.ev.allDay));
  }

  // ---------- iCalendar (.ics) ----------

  function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  function icsUnescape(s) { return String(s).replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }
  const fold = (line) => { const out = []; let rest = line; while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74); } out.push(rest); return out.join('\r\n'); };
  const icsDate = (d, allDay) => (allDay ? ymd(d).replace(/-/g, '') : `${ymd(d).replace(/-/g, '')}T${pad(d.getHours())}${pad(d.getMinutes())}00`);

  function toICS() {
    const now = new Date();
    const utc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MyOffice//Calendario//PT', 'CALSCALE:GREGORIAN'];
    for (const e of cal.events) {
      const s = parse(e.start);
      const en = parse(e.end) || s;
      lines.push('BEGIN:VEVENT', `UID:${e.id}@myoffice`, `DTSTAMP:${utc}`);
      lines.push(e.allDay ? `DTSTART;VALUE=DATE:${icsDate(s, true)}` : `DTSTART:${icsDate(s)}`);
      lines.push(e.allDay ? `DTEND;VALUE=DATE:${icsDate(addDays(en, 1), true)}` : `DTEND:${icsDate(en)}`);
      lines.push(`SUMMARY:${icsEscape(e.title)}`);
      if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
      if (e.notes) lines.push(`DESCRIPTION:${icsEscape(e.notes)}`);
      lines.push(`CATEGORIES:${icsEscape(calOf(e).name)}`);
      if (e.repeat !== 'none') {
        const freq = { daily: 'DAILY', weekdays: 'WEEKLY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' }[e.repeat];
        let rule = `RRULE:FREQ=${freq}`;
        if (e.repeat === 'weekdays') rule += ';BYDAY=MO,TU,WE,TH,FR';
        if (e.interval > 1) rule += `;INTERVAL=${e.interval}`;
        if (e.until) rule += `;UNTIL=${e.until.replace(/-/g, '')}`;
        else if (e.count) rule += `;COUNT=${e.count}`;
        lines.push(rule);
        for (const x of e.skip) lines.push(e.allDay ? `EXDATE;VALUE=DATE:${icsDate(parse(x), true)}` : `EXDATE:${icsDate(parse(x))}`);
      }
      if (e.remind !== '') lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(e.title)}`, `TRIGGER:-PT${e.remind}M`, 'END:VALARM');
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
  }

  function icsTime(value, params) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
    if (!m) return null;
    const allDay = !m[4] || /VALUE=DATE(?!-)/i.test(params);
    if (m[7]) return { date: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))), allDay: false };
    return { date: new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)), allDay };
  }

  function fromICS(text, calId) {
    const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
    const events = [];
    let cur = null;
    let inAlarm = false;
    for (const line of lines) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const head = line.slice(0, i);
      const value = line.slice(i + 1);
      const [name, ...rest] = head.split(';');
      const params = rest.join(';');
      const key = name.toUpperCase();
      if (key === 'BEGIN' && /^VEVENT$/i.test(value)) { cur = { skip: [] }; continue; }
      if (key === 'BEGIN' && /^VALARM$/i.test(value)) { inAlarm = true; continue; }
      if (key === 'END' && /^VALARM$/i.test(value)) { inAlarm = false; continue; }
      if (key === 'END' && /^VEVENT$/i.test(value)) {
        if (cur && cur.start) events.push(cur);
        cur = null;
        if (events.length >= MAX_EVENTS) break;
        continue;
      }
      if (!cur) continue;
      if (inAlarm) {
        const t = key === 'TRIGGER' && /^-?P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i.exec(value);
        if (t) { const mins = (+(t[1] || 0)) * 1440 + (+(t[2] || 0)) * 60 + (+(t[3] || 0)); cur.remind = Object.hasOwn(REMIND, String(mins)) ? mins : 15; }
        continue;
      }
      if (key === 'SUMMARY') cur.title = icsUnescape(value);
      else if (key === 'LOCATION') cur.location = icsUnescape(value);
      else if (key === 'DESCRIPTION') cur.notes = icsUnescape(value);
      else if (key === 'UID') cur.id = 'i' + value.replace(/[^\w.-]/g, '').slice(0, 120);
      else if (key === 'DTSTART' || key === 'DTEND') {
        const t = icsTime(value, params);
        if (!t) continue;
        if (key === 'DTSTART') { cur.start = t.allDay ? ymd(t.date) : stamp(t.date); cur.allDay = t.allDay; }
        else cur.end = t.allDay ? ymd(addDays(t.date, -1)) : stamp(t.date);
      } else if (key === 'EXDATE') {
        for (const v of value.split(',')) { const t = icsTime(v, params); if (t) cur.skip.push(t.allDay ? ymd(t.date) : stamp(t.date)); }
      } else if (key === 'RRULE') {
        const r = Object.fromEntries(value.split(';').map((p) => p.split('=')).map(([k, v]) => [String(k).toUpperCase(), v || '']));
        const weekdays = r.FREQ === 'WEEKLY' && /^MO,TU,WE,TH,FR$/i.test(r.BYDAY || '');
        cur.repeat = weekdays ? 'weekdays' : { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }[r.FREQ] || 'none';
        if (r.INTERVAL) cur.interval = parseInt(r.INTERVAL, 10) || 1;
        if (r.COUNT) cur.count = parseInt(r.COUNT, 10) || 0;
        if (r.UNTIL) { const t = icsTime(r.UNTIL, ''); if (t) cur.until = ymd(t.date); }
      }
    }
    return events.map((e) => ({ ...e, cal: calId }));
  }

  // ---------- Desenho ----------

  function render() {
    for (const [k, b] of Object.entries(viewButtons)) b.classList.toggle('on', k === view);
    renderSide();
    if (view === 'month') renderMonth();
    else if (view === 'agenda') renderAgenda();
    else renderDays(view === 'week' ? 7 : 1);
    const n = cal.events.length;
    statusEl.textContent = `${n} evento${n === 1 ? '' : 's'} · ${cal.calendars.length} calendário${cal.calendars.length === 1 ? '' : 's'}`;
  }

  function eventChip(o, compact) {
    const c = calOf(o.ev);
    const chip = h('button', { type: 'button', class: 'cal-event' + (o.ev.allDay ? ' all-day' : ''), style: `--ev:${c.color}`, title: `${o.ev.title}${o.ev.location ? ' — ' + o.ev.location : ''}` },
      !o.ev.allDay && compact ? h('span', { class: 'cal-time' }, timeText(o.start)) : null,
      h('span', { class: 'cal-title' }, o.ev.title));
    chip.addEventListener('click', (e) => { e.stopPropagation(); editEvent(o.ev, o.start); });
    return chip;
  }

  function renderMonth() {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = weekStart(first);
    const end = addDays(start, 42);
    titleEl.textContent = `${MONTHS[cursor.getMonth()]} de ${cursor.getFullYear()}`;
    const occ = between(start, end);
    const t = today();
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i);
      const next = addDays(d, 1);
      const list = occ.filter((o) => o.start < next && o.end > d);
      const more = list.length > 4 ? h('span', { class: 'cal-more' }, `+${list.length - 4} mais`) : null;
      const cell = h('div', { class: 'cal-cell' + (d.getMonth() !== cursor.getMonth() ? ' other' : '') + (sameDay(d, t) ? ' today' : ''), 'data-date': ymd(d), role: 'gridcell', tabindex: '-1' },
        h('button', { type: 'button', class: 'cal-daynum', title: 'Ver o dia', onclick: (e) => { e.stopPropagation(); cursor = d; view = 'day'; render(); } }, String(d.getDate())),
        h('div', { class: 'cal-cell-events' }, list.slice(0, 4).map((o) => eventChip(o, true)), more));
      cell.addEventListener('dblclick', () => newEvent(d));
      cell.addEventListener('click', (e) => { if (e.target === cell || e.target.classList.contains('cal-cell-events')) newEvent(d); });
      cells.push(cell);
    }
    gridEl.className = 'cal-grid month';
    gridEl.replaceChildren(h('div', { class: 'cal-weekdays' }, WEEKDAYS.map((w) => h('div', null, w))), h('div', { class: 'cal-month', role: 'grid' }, cells));
  }

  function renderDays(n) {
    const start = n === 7 ? weekStart(cursor) : new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
    const end = addDays(start, n);
    titleEl.textContent = n === 7 ? `${dayText(start).replace(/ de \d{4}$/, '')} – ${dayText(addDays(end, -1))}` : `${['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'][start.getDay()]}, ${dayText(start)}`;
    const occ = between(start, end);
    const t = today();
    const HOUR = 44;
    const cols = [];
    const heads = [];
    for (let i = 0; i < n; i++) {
      const d = addDays(start, i);
      const next = addDays(d, 1);
      const dayOcc = occ.filter((o) => o.start < next && o.end > d);
      heads.push(h('div', { class: 'cal-col-head' + (sameDay(d, t) ? ' today' : '') }, h('span', null, WEEKDAYS[(d.getDay() + 6) % 7]), h('strong', null, String(d.getDate())),
        h('div', { class: 'cal-allday' }, dayOcc.filter((o) => o.ev.allDay || o.end - o.start >= 86400000).map((o) => eventChip(o, false)))));
      const col = h('div', { class: 'cal-col', 'data-date': ymd(d), style: `height:${HOUR * 24}px` });
      // Eventos sobrepostos ficam lado a lado.
      const timed = dayOcc.filter((o) => !o.ev.allDay && o.end - o.start < 86400000);
      const lanes = [];
      for (const o of timed) {
        let lane = lanes.findIndex((end) => end <= o.start);
        if (lane < 0) { lane = lanes.length; lanes.push(o.end); } else lanes[lane] = o.end;
        o.lane = lane;
      }
      for (const o of timed) {
        const s = Math.max(0, (o.start - d) / 3600000);
        const e = Math.min(24, (o.end - d) / 3600000);
        const chip = eventChip(o, true);
        chip.classList.add('timed');
        chip.style.top = s * HOUR + 'px';
        chip.style.height = Math.max(20, (e - s) * HOUR - 2) + 'px';
        chip.style.left = `calc(${(o.lane / lanes.length) * 100}% + 2px)`;
        chip.style.width = `calc(${100 / lanes.length}% - 4px)`;
        col.append(chip);
      }
      if (sameDay(d, t)) { const now = new Date(); col.append(h('div', { class: 'cal-now', style: `top:${(now.getHours() + now.getMinutes() / 60) * HOUR}px` })); }
      col.addEventListener('dblclick', (e) => {
        if (e.target !== col) return;
        const hour = Math.floor(e.offsetY / HOUR * 2) / 2;
        newEvent(new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(hour), hour % 1 ? 30 : 0));
      });
      cols.push(col);
    }
    const hours = h('div', { class: 'cal-hours' }, Array.from({ length: 24 }, (_, i) => h('div', { style: `height:${HOUR}px` }, i ? `${pad(i)}:00` : '')));
    const body = h('div', { class: 'cal-days-body' }, hours, h('div', { class: 'cal-cols', style: `--n:${n}` }, cols));
    gridEl.className = 'cal-grid days';
    gridEl.replaceChildren(h('div', { class: 'cal-days-head', style: `--n:${n}` }, h('div'), heads), body);
    body.scrollTop = HOUR * 7.5;
  }

  function renderAgenda() {
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
    const end = addDays(start, 60);
    titleEl.textContent = `Agenda a partir de ${dayText(start)}`;
    const occ = between(start, end);
    const groups = new Map();
    for (const o of occ) {
      const key = ymd(o.start < start ? start : o.start);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
    }
    gridEl.className = 'cal-grid agenda';
    if (!groups.size) { gridEl.replaceChildren(h('p', { class: 'cal-empty' }, 'Não há eventos nos próximos 60 dias. Faça duplo clique num dia, ou use «Novo evento».')); return; }
    gridEl.replaceChildren(...[...groups].map(([key, list]) => h('section', { class: 'cal-agenda-day' },
      h('h3', null, dayText(parse(key))),
      list.map((o) => {
        const row = h('button', { type: 'button', class: 'cal-agenda-row', style: `--ev:${calOf(o.ev).color}` },
          h('span', { class: 'cal-agenda-time' }, o.ev.allDay ? 'Todo o dia' : `${timeText(o.start)} – ${timeText(o.end)}`),
          h('span', { class: 'cal-agenda-title' }, o.ev.title, o.ev.location ? h('small', null, ' · ' + o.ev.location) : null));
        row.addEventListener('click', () => editEvent(o.ev, o.start));
        return row;
      }))));
  }

  function renderSide() {
    const t = today();
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = weekStart(first);
    const mini = h('div', { class: 'cal-mini' },
      h('div', { class: 'cal-mini-head' }, `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}`),
      h('div', { class: 'cal-mini-grid' }, WEEKDAYS.map((w) => h('span', { class: 'cal-mini-wd' }, w[0].toUpperCase())),
        Array.from({ length: 42 }, (_, i) => {
          const d = addDays(start, i);
          return h('button', { type: 'button', class: 'cal-mini-day' + (d.getMonth() !== cursor.getMonth() ? ' other' : '') + (sameDay(d, t) ? ' today' : '') + (sameDay(d, cursor) ? ' sel' : ''), onclick: () => { cursor = d; if (view === 'month' && d.getMonth() !== cursor.getMonth()) view = 'month'; render(); } }, String(d.getDate()));
        })));
    const list = h('div', { class: 'cal-calendars' }, h('div', { class: 'cal-side-title' }, 'Calendários'),
      cal.calendars.map((c) => {
        const box = h('input', { type: 'checkbox', checked: c.visible, 'aria-label': 'Mostrar ' + c.name });
        box.addEventListener('change', () => { c.visible = box.checked; changed(); render(); });
        const name = h('span', { class: 'cal-cal-name', title: 'Mudar o nome (duplo clique)' }, c.name);
        name.addEventListener('dblclick', async () => {
          const res = await MO.dialog({ title: 'Calendário', fields: [{ name: 'n', label: 'Nome', value: c.name }], okLabel: 'Guardar' });
          if (res && res.n.trim()) { c.name = res.n.trim().slice(0, 80); changed(); render(); }
        });
        return h('label', { class: 'cal-cal', style: `--ev:${c.color}` }, box, h('span', { class: 'cal-dot' }), name);
      }),
      h('button', { type: 'button', class: 'btn cal-add-cal', onclick: addCalendar }, '+ Calendário'));
    sideEl.replaceChildren(h('button', { type: 'button', class: 'btn primary cal-new', onclick: () => newEvent(view === 'month' ? cursor : null) }, '+ Novo evento'), mini, list);
  }

  // ---------- Editar ----------

  function changed() { ctx.dirty(); }

  function newEvent(day) {
    const base = day || cursor;
    const now = new Date();
    const hour = day && (day.getHours() || day.getMinutes()) ? day : new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.min(22, now.getHours() + 1), 0);
    editEvent({ id: null, title: '', start: stamp(hour), end: stamp(new Date(hour.getTime() + 3600000)), allDay: false, location: '', notes: '', cal: (cal.calendars.find((c) => c.visible) || cal.calendars[0]).id, repeat: 'none', until: '', count: 0, interval: 1, remind: '', skip: [] });
  }

  function editEvent(ev, occurrence) {
    const isNew = !ev.id;
    const s = parse(ev.start);
    const en = parse(ev.end) || s;
    const f = {
      title: h('input', { type: 'text', value: ev.title, placeholder: 'Título do evento', maxlength: 300, required: true }),
      allDay: h('input', { type: 'checkbox', checked: ev.allDay }),
      sDate: h('input', { type: 'date', value: ymd(s) }),
      sTime: h('input', { type: 'time', value: timeText(s), step: 300 }),
      eDate: h('input', { type: 'date', value: ymd(en) }),
      eTime: h('input', { type: 'time', value: timeText(en), step: 300 }),
      location: h('input', { type: 'text', value: ev.location, placeholder: 'Sala, morada ou ligação', maxlength: 300 }),
      cal: h('select', null, cal.calendars.map((c) => h('option', { value: c.id, selected: c.id === ev.cal }, c.name))),
      repeat: h('select', null, Object.entries(REPEAT).map(([k, v]) => h('option', { value: k, selected: k === ev.repeat }, v))),
      until: h('input', { type: 'date', value: ev.until || '' }),
      remind: h('select', null, Object.entries(REMIND).map(([k, v]) => h('option', { value: k, selected: String(ev.remind) === k }, v))),
      notes: h('textarea', { rows: 3, maxlength: 20000, placeholder: 'Notas' })
    };
    f.notes.value = ev.notes;
    const syncAllDay = () => { f.sTime.hidden = f.eTime.hidden = f.allDay.checked; };
    const syncRepeat = () => { untilRow.hidden = f.repeat.value === 'none'; };
    f.allDay.addEventListener('change', syncAllDay);
    f.repeat.addEventListener('change', syncRepeat);
    // Ao mudar o início, o fim acompanha (mantém a duração).
    const dur = en - s;
    const moveEnd = () => { const ns = parse(`${f.sDate.value}T${f.sTime.value || '00:00'}`); if (ns) { const ne = new Date(ns.getTime() + dur); f.eDate.value = ymd(ne); f.eTime.value = timeText(ne); } };
    f.sDate.addEventListener('change', moveEnd);
    f.sTime.addEventListener('change', moveEnd);
    const row = (label, ...els) => h('label', { class: 'cal-form-row' }, h('span', null, label), h('div', { class: 'cal-form-fields' }, ...els));
    const untilRow = row('Até', f.until, h('small', null, '(opcional)'));
    const dlg = h('dialog', { class: 'mo-dialog cal-dialog' });
    const close = () => dlg.close();
    const del = !isNew ? h('button', { type: 'button', class: 'btn danger', onclick: () => { removeEvent(ev, occurrence); close(); } }, ev.repeat !== 'none' ? 'Eliminar…' : 'Eliminar') : null;
    const form = h('form', { method: 'dialog' },
      h('h2', null, isNew ? 'Novo evento' : 'Evento'),
      f.title,
      row('Início', f.sDate, f.sTime),
      row('Fim', f.eDate, f.eTime),
      h('label', { class: 'cal-check' }, f.allDay, ' Todo o dia'),
      row('Local', f.location),
      row('Calendário', f.cal),
      row('Repetir', f.repeat),
      untilRow,
      row('Lembrete', f.remind),
      f.notes,
      h('div', { class: 'dialog-actions' }, del, h('span', { style: 'flex:1' }), h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancelar'), h('button', { type: 'submit', class: 'btn primary' }, 'Guardar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const allDay = f.allDay.checked;
      const start = parse(allDay ? f.sDate.value : `${f.sDate.value}T${f.sTime.value || '00:00'}`);
      let end = parse(allDay ? f.eDate.value : `${f.eDate.value}T${f.eTime.value || '00:00'}`) || start;
      if (!start) return MO.toast('Indique a data de início.');
      if (end < start) return MO.toast('O fim não pode ser antes do início.');
      const data = cleanEvent({ ...ev, id: ev.id || uid(), title: f.title.value.trim(), start: allDay ? ymd(start) : stamp(start), end: allDay ? ymd(end) : stamp(end), allDay, location: f.location.value.trim(), notes: f.notes.value, cal: f.cal.value, repeat: f.repeat.value, until: f.until.value, remind: f.remind.value === '' ? '' : Number(f.remind.value) }, cal.calendars.map((c) => c.id));
      const i = cal.events.findIndex((x) => x.id === data.id);
      if (i >= 0) cal.events[i] = data; else cal.events.push(data);
      changed();
      close();
      render();
    });
    dlg.append(form);
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    syncAllDay();
    syncRepeat();
    dlg.showModal();
    f.title.focus();
  }

  async function removeEvent(ev, occurrence) {
    if (ev.repeat !== 'none' && occurrence) {
      const res = await MO.dialog({ title: 'Eliminar evento que se repete', message: `"${ev.title}"`, okLabel: 'Só esta ocorrência', cancelLabel: 'Todas' });
      if (res) {
        ev.skip.push(ev.allDay ? ymd(occurrence) : stamp(occurrence));
        changed();
        render();
        return;
      }
    }
    cal.events = cal.events.filter((x) => x.id !== ev.id);
    changed();
    render();
  }

  async function addCalendar() {
    const res = await MO.dialog({ title: 'Novo calendário', fields: [{ name: 'n', label: 'Nome', value: '' }], okLabel: 'Criar' });
    if (!res || !res.n.trim()) return;
    if (cal.calendars.length >= 50) return MO.toast('Máximo de 50 calendários.');
    cal.calendars.push({ id: 'c' + Date.now().toString(36), name: res.n.trim().slice(0, 80), color: COLORS[cal.calendars.length % COLORS.length], visible: true });
    changed();
    render();
  }

  async function importICS() {
    const picked = await MO.pickFile({ accept: '.ics,text/calendar', maxBytes: 20 * 1024 * 1024 });
    if (!picked) return;
    const target = cal.calendars.find((c) => c.visible) || cal.calendars[0];
    const ids = cal.calendars.map((c) => c.id);
    const imported = fromICS(picked.content, target.id).map((e) => cleanEvent(e, ids)).filter(Boolean);
    const known = new Set(cal.events.map((e) => e.id));
    const fresh = imported.filter((e) => !known.has(e.id));
    cal.events.push(...fresh.slice(0, MAX_EVENTS - cal.events.length));
    changed();
    render();
    MO.toast(`${fresh.length} evento(s) importado(s) para "${target.name}".`);
  }

  function move(dir) {
    if (dir === 0) cursor = today();
    else if (view === 'month') cursor = new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1);
    else cursor = addDays(cursor, dir * (view === 'week' ? 7 : view === 'agenda' ? 30 : 1));
    render();
  }

  function setView(v) { view = v; render(); }

  // Lembretes: enquanto o programa está aberto, avisa à hora marcada.
  function checkReminders() {
    if (!cal) return;
    const now = new Date();
    for (const o of between(addDays(now, -1), addDays(now, 2))) {
      if (o.ev.remind === '') continue;
      const at = new Date(o.start.getTime() - o.ev.remind * 60000);
      const key = o.ev.id + '|' + o.start.getTime();
      if (at <= now && now - at < 10 * 60000 && !reminded.has(key)) {
        reminded.add(key);
        MO.toast(`🔔 ${o.ev.allDay ? 'Hoje' : timeText(o.start)}: ${o.ev.title}${o.ev.location ? ' — ' + o.ev.location : ''}`);
      }
    }
  }

  function buildRibbon() {
    const B = MO.bigButton;
    const V = (k, icon, label, title) => (viewButtons[k] = B(icon, label, title, () => setView(k)));
    return MO.ribbon([
      {
        label: 'Base',
        groups: [
          { label: 'Novo', rows: [[B('fileNew', 'Novo evento', 'Criar um evento (ou duplo clique num dia)', () => newEvent(null)), B('folder', 'Calendário', 'Acrescentar um calendário (Trabalho, Família…)', addCalendar)]] },
          { label: 'Ir para', rows: [[B('arrowLeftSmall', 'Anterior', 'Período anterior', () => move(-1)), B('today', 'Hoje', 'Voltar a hoje', () => move(0)), B('arrowRight', 'Seguinte', 'Período seguinte', () => move(1))]] },
          { label: 'Vista', rows: [[V('day', 'pageSetup', 'Dia', 'Vista de um dia'), V('week', 'grid', 'Semana', 'Vista da semana'), V('month', 'calendar', 'Mês', 'Vista do mês'), V('agenda', 'bullets', 'Agenda', 'Lista dos próximos eventos')]] }
        ]
      },
      {
        label: 'Partilhar',
        groups: [
          { label: 'iCalendar', rows: [[B('export', 'Importar .ics', 'Juntar eventos de um ficheiro .ics (Outlook, Google, Apple)', importICS)]] }
        ]
      }
    ], () => ctx.file());
  }

  MO.modules.calendar = {
    id: 'calendar', label: 'Calendário', ext: 'mocal', filterName: 'Calendário MyOffice', defaultName: 'Calendário',

    init(container, context) {
      ctx = context;
      titleEl = h('h2', { class: 'cal-heading' });
      gridEl = h('div', { class: 'cal-grid' });
      sideEl = h('aside', { class: 'cal-side' });
      root = h('div', { class: 'cal-body' }, sideEl, h('div', { class: 'cal-main' }, h('div', { class: 'cal-top' }, titleEl), gridEl));
      statusEl = h('span', { class: 'status-text' });
      container.append(buildRibbon(), root, h('div', { class: 'statusbar' }, statusEl));
      setInterval(checkReminders, 30000);
      document.addEventListener('keydown', (e) => {
        if (document.body.dataset.current !== 'calendar' || document.querySelector('dialog[open]')) return;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key.toLowerCase();
        if (k === 'arrowleft' || k === 'p') { move(-1); e.preventDefault(); }
        else if (k === 'arrowright' || k === 'n') { move(1); e.preventDefault(); }
        else if (k === 't') move(0);
        else if (k === 'd') setView('day');
        else if (k === 'w' || k === 's') setView('week');
        else if (k === 'm') setView('month');
        else if (k === 'a') setView('agenda');
      });
    },

    newDoc() {
      cal = blank();
      cursor = today();
      reminded = new Set();
      render();
    },

    serialize() {
      return JSON.stringify({ format: 'myoffice-calendar', version: 1, ...cal });
    },

    load(text, ext) {
      if (ext === 'ics') {
        const base = blank();
        cal = { calendars: [base.calendars[0]], events: [] };
        cal.events = fromICS(text, 'c1').map((e) => cleanEvent(e, ['c1'])).filter(Boolean);
      } else {
        const data = JSON.parse(text);
        if (!data || data.format !== 'myoffice-calendar') throw new Error('Formato inválido');
        cal = cleanCal(data);
      }
      // Abre no mês do próximo evento (ou hoje).
      const next = cal.events.map((e) => parse(e.start)).filter((d) => d >= today()).sort((a, b) => a - b)[0];
      cursor = next && next - today() < 365 * 86400000 ? next : today();
      reminded = new Set();
      render();
    },

    exports: [
      { label: 'iCalendar (.ics) — Outlook, Google, Apple', ext: 'ics', filterName: 'iCalendar', mime: 'text/calendar', get: () => toICS() },
      { label: 'Tabela para o Excel (.csv)', ext: 'csv', filterName: 'CSV', mime: 'text/csv', get: () => {
        const q = (v) => '"' + String(v).replace(/"/g, '""').replace(/^([=+\-@\t\r])/, "'$1") + '"';
        return '\uFEFF' + ['Título;Início;Fim;Todo o dia;Local;Calendário;Repetição;Notas', ...cal.events.map((e) => [e.title, e.start.replace('T', ' '), e.end.replace('T', ' '), e.allDay ? 'sim' : 'não', e.location, calOf(e).name, REPEAT[e.repeat], e.notes].map(q).join(';'))].join('\r\n');
      } }
    ],

    print() {
      const node = h('div', { class: 'cal-print' }, h('h1', null, titleEl.textContent), gridEl.cloneNode(true));
      return { node, page: view === 'month' ? 'A4 landscape' : 'A4 portrait', margin: '10mm' };
    },

    // Usado pelos testes.
    _debug: { cal: () => cal, between: (a, b) => between(parse(a), parse(b)), toICS: () => toICS(), fromICS: (t) => fromICS(t, 'c1'), setView, move, cursor: () => cursor, setCursor: (s) => { cursor = parse(s); render(); } },

    show() { render(); }
  };
})();
