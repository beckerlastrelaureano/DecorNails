/**
 * admin.js — Panel privado de Decor Nails (Agenda + Turnos de hoy)
 * -----------------------------------------------------------------------
 * Magali entra con email y contraseña (Firebase Authentication). Las
 * reglas de Firestore solo le dejan a su cuenta leer los turnos con
 * nombre y WhatsApp, marcar pagos y bloquear horas. Acá puede ver el
 * detalle completo de cada turno (nombre, WhatsApp, servicio), cancelar
 * turnos, y bloquear/desbloquear una hora puntual o el día completo
 * (feriado, ausencia, etc).
 *
 * Usa las mismas colecciones que la página pública:
 *  - franjasDecorNails/{fecha}_{hora}  → existe si esa hora está tomada
 *  - turnosDecorNails/{turnoId}        → el turno completo
 */

firebase.initializeApp(FIREBASE_CONFIG);
const db = firebase.firestore();
const auth = firebase.auth();

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];

function formatoFecha(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
function fechaDesdeInput(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function horasDelDia() {
  const horas = [];
  for (let h = HORARIO.horaApertura; h < HORARIO.horaCierre; h++) horas.push(h);
  return horas;
}
function idFranja(fechaStr, hora) { return `${fechaStr}_${hora}`; }

// Arma un link de WhatsApp a partir de un número suelto que puso la
// clienta (con o sin código de país). Heurística para Argentina: si son
// 10 dígitos (código de área + número), le agrega "549" adelante.
function normalizarWhatsappAR(numeroCrudo) {
  let n = (numeroCrudo || '').replace(/\D/g, '');
  if (n.length === 10) n = '549' + n;
  else if (n.startsWith('54') && !n.startsWith('549')) n = '549' + n.slice(2);
  return n;
}

// ------------------------------------------------------------------
// Tabs
// ------------------------------------------------------------------
const elTabAgenda = document.getElementById('tab-agenda');
const elTabHoy = document.getElementById('tab-hoy');
const elTabPagos = document.getElementById('tab-pagos');
const elTabGanancias = document.getElementById('tab-ganancias');
const elTabAjustes = document.getElementById('tab-ajustes');
const elVistaAgenda = document.getElementById('vista-agenda');
const elVistaHoy = document.getElementById('vista-hoy');
const elVistaPagos = document.getElementById('vista-pagos');
const elVistaGanancias = document.getElementById('vista-ganancias');
const elVistaAjustes = document.getElementById('vista-ajustes');

function mostrarTab(nombre) {
  elTabAgenda.classList.toggle('activa', nombre === 'agenda');
  elTabHoy.classList.toggle('activa', nombre === 'hoy');
  elTabPagos.classList.toggle('activa', nombre === 'pagos');
  elTabGanancias.classList.toggle('activa', nombre === 'ganancias');
  elTabAjustes.classList.toggle('activa', nombre === 'ajustes');
  elVistaAgenda.classList.toggle('oculto', nombre !== 'agenda');
  elVistaHoy.classList.toggle('oculto', nombre !== 'hoy');
  elVistaPagos.classList.toggle('oculto', nombre !== 'pagos');
  elVistaGanancias.classList.toggle('oculto', nombre !== 'ganancias');
  elVistaAjustes.classList.toggle('oculto', nombre !== 'ajustes');
}

elTabAgenda.addEventListener('click', () => mostrarTab('agenda'));
elTabHoy.addEventListener('click', () => { mostrarTab('hoy'); renderizarHoy(); });
elTabPagos.addEventListener('click', () => { mostrarTab('pagos'); renderizarPagos(); });
elTabGanancias.addEventListener('click', () => { mostrarTab('ganancias'); renderizarGanancias(); });
elTabAjustes.addEventListener('click', () => { mostrarTab('ajustes'); renderizarAjustes(); });

// ------------------------------------------------------------------
// AGENDA
// ------------------------------------------------------------------
const elInputFecha = document.getElementById('input-fecha');
const elDiaTitulo = document.getElementById('dia-titulo');
const elDiaCerrado = document.getElementById('dia-cerrado');
const elListaAgenda = document.getElementById('lista-agenda');
const elAccionesBloqueo = document.getElementById('acciones-bloqueo');

let fechaActual = new Date();

function irAFecha(d) {
  fechaActual = d;
  elInputFecha.value = formatoFecha(d);
  renderizarAgenda();
}

document.getElementById('btn-dia-anterior').addEventListener('click', () => {
  const d = new Date(fechaActual); d.setDate(d.getDate() - 1); irAFecha(d);
});
document.getElementById('btn-dia-siguiente').addEventListener('click', () => {
  const d = new Date(fechaActual); d.setDate(d.getDate() + 1); irAFecha(d);
});
elInputFecha.addEventListener('change', () => {
  if (elInputFecha.value) irAFecha(fechaDesdeInput(elInputFecha.value));
});

async function traerEstadoDiaCompleto(fechaStr) {
  const horas = horasDelDia();
  const snaps = await Promise.all(
    horas.map(h => db.collection('franjasDecorNails').doc(idFranja(fechaStr, h)).get())
  );
  const estado = {};
  horas.forEach((h, i) => { estado[h] = snaps[i].exists ? { id: snaps[i].id, ...snaps[i].data() } : null; });
  return estado;
}

async function traerTurno(turnoId) {
  const snap = await db.collection('turnosDecorNails').doc(turnoId).get();
  return snap.exists ? { id: snap.id, ...snap.data() } : null;
}

async function renderizarAgenda() {
  const fechaStr = formatoFecha(fechaActual);
  const diaSemana = fechaActual.getDay();
  elDiaTitulo.textContent = `${DIAS_SEMANA[diaSemana]} ${fechaActual.getDate()} de ${MESES[fechaActual.getMonth()]}`;

  if (!HORARIO.diasHabiles.includes(diaSemana)) {
    elDiaCerrado.classList.remove('oculto');
    elListaAgenda.classList.add('oculto');
    elAccionesBloqueo.innerHTML = '';
    return;
  }
  elDiaCerrado.classList.add('oculto');
  elListaAgenda.classList.remove('oculto');
  elListaAgenda.innerHTML = '<p style="color:var(--carbon-suave);font-size:14px;">Cargando…</p>';

  const estadoDia = await traerEstadoDiaCompleto(fechaStr);
  pintarAccionesBloqueo(fechaStr, estadoDia);
  await pintarAgendaDelDia(fechaStr, estadoDia);
}

function pintarAccionesBloqueo(fechaStr, estadoDia) {
  const horas = horasDelDia();
  const hayTurnoEseDia = horas.some(h => estadoDia[h] && estadoDia[h].tipo === 'turno');
  const todoBloqueado = horas.every(h => estadoDia[h] && estadoDia[h].tipo === 'bloqueo');

  elAccionesBloqueo.innerHTML = '';
  const btn = document.createElement('button');
  if (todoBloqueado) {
    btn.textContent = 'Desbloquear el día';
    btn.addEventListener('click', () => desbloquearDia(fechaStr));
  } else {
    btn.textContent = 'Bloquear todo el día (feriado)';
    btn.addEventListener('click', () => bloquearDia(fechaStr, hayTurnoEseDia));
  }
  elAccionesBloqueo.appendChild(btn);
}

async function pintarAgendaDelDia(fechaStr, estadoDia) {
  const horas = horasDelDia();
  elListaAgenda.innerHTML = '';

  for (const hora of horas) {
    const info = estadoDia[hora];
    const div = document.createElement('div');
    div.className = 'franja';

    if (info && info.tipo === 'turno' && info.esInicio) {
      const turno = await traerTurno(info.turnoId);
      div.classList.add('ocupada');
      div.innerHTML = `
        <div class="franja-cabecera" style="cursor:default;">
          <span class="hora">${String(hora).padStart(2,'0')}:00</span>
          <span class="estado">${turno ? turno.servicio : 'Turno'}</span>
        </div>
        <div class="panel-servicio">
          <div class="cliente">${turno ? turno.clienteNombre : ''} — $${turno ? turno.precio.toLocaleString('es-AR') : ''}</div>
          <div class="acciones">
            <a href="https://wa.me/${normalizarWhatsappAR(turno ? turno.clienteWhatsapp : '')}" target="_blank" rel="noopener">WhatsApp</a>
            <button type="button" data-turno="${info.turnoId}">Cancelar turno</button>
          </div>
        </div>`;
      div.querySelector('button[data-turno]').addEventListener('click', () => cancelarTurno(fechaStr, info.turnoId));
    } else if (info && info.tipo === 'turno' && !info.esInicio) {
      // segunda franja de un servicio largo (ej. esculpidas) — ya se mostró arriba
      div.classList.add('ocupada');
      div.innerHTML = `<div class="franja-cabecera" style="cursor:default;"><span class="hora">${String(hora).padStart(2,'0')}:00</span><span class="estado">(continúa el turno anterior)</span></div>`;
    } else if (info && info.tipo === 'bloqueo') {
      div.classList.add('bloqueada');
      div.innerHTML = `
        <div class="franja-cabecera" style="cursor:default;">
          <span class="hora">${String(hora).padStart(2,'0')}:00</span>
          <span class="estado">${info.motivo || 'Bloqueado'}</span>
        </div>
        <div class="panel-servicio">
          <div class="acciones"><button type="button">Desbloquear esta hora</button></div>
        </div>`;
      div.querySelector('button').addEventListener('click', () => desbloquearHora(fechaStr, hora));
    } else {
      div.classList.add('disponible');
      div.innerHTML = `
        <div class="franja-cabecera" style="cursor:default;">
          <span class="hora">${String(hora).padStart(2,'0')}:00</span>
          <span class="estado">Disponible</span>
        </div>
        <div class="panel-servicio">
          <div class="acciones"><button type="button">Bloquear esta hora</button></div>
        </div>`;
      div.querySelector('button').addEventListener('click', () => bloquearHora(fechaStr, hora));
    }

    elListaAgenda.appendChild(div);
  }
}

async function bloquearHora(fechaStr, hora) {
  const motivo = prompt('Motivo (opcional):', 'No disponible');
  if (motivo === null) return;
  await db.collection('franjasDecorNails').doc(idFranja(fechaStr, hora)).set({
    tipo: 'bloqueo', motivo: motivo || 'No disponible',
  });
  renderizarAgenda();
}

async function desbloquearHora(fechaStr, hora) {
  await db.collection('franjasDecorNails').doc(idFranja(fechaStr, hora)).delete();
  renderizarAgenda();
}

async function bloquearDia(fechaStr, hayTurnoEseDia) {
  if (hayTurnoEseDia) {
    if (!confirm('Ya hay turnos reservados ese día. Se van a bloquear solo las horas libres (las que ya tienen turno quedan igual). ¿Seguimos?')) return;
  } else if (!confirm('¿Bloquear todo el día?')) {
    return;
  }
  const motivo = prompt('Motivo (ej: Feriado):', 'Feriado') || 'Feriado';
  const horas = horasDelDia();
  const estadoDia = await traerEstadoDiaCompleto(fechaStr);
  const batch = db.batch();
  horas.forEach(h => {
    if (!estadoDia[h]) {
      batch.set(db.collection('franjasDecorNails').doc(idFranja(fechaStr, h)), { tipo: 'bloqueo', motivo });
    }
  });
  await batch.commit();
  renderizarAgenda();
}

async function desbloquearDia(fechaStr) {
  if (!confirm('¿Desbloquear todo el día?')) return;
  const horas = horasDelDia();
  const estadoDia = await traerEstadoDiaCompleto(fechaStr);
  const batch = db.batch();
  horas.forEach(h => {
    if (estadoDia[h] && estadoDia[h].tipo === 'bloqueo') {
      batch.delete(db.collection('franjasDecorNails').doc(idFranja(fechaStr, h)));
    }
  });
  await batch.commit();
  renderizarAgenda();
}

async function cancelarTurno(fechaStr, turnoId) {
  if (!confirm('¿Cancelar este turno?')) return;
  // Buscamos TODAS las franjas que apunten a este turno (por si ocupaba
  // más de una hora) y las borramos junto con el turno. Hacerlo así, en
  // vez de mirar turno.franjas, funciona incluso si el turno ya no existe
  // (por ejemplo, si se borró a mano desde la consola de Firebase sin
  // borrar también sus franjas).
  const franjasSnap = await db.collection('franjasDecorNails').where('turnoId', '==', turnoId).get();
  const batch = db.batch();
  franjasSnap.forEach(doc => batch.delete(doc.ref));
  batch.delete(db.collection('turnosDecorNails').doc(turnoId));
  await batch.commit();
  renderizarAgenda();
}

// ------------------------------------------------------------------
// TURNOS DE HOY
// ------------------------------------------------------------------
// Guarda si el turno está pagado y cuándo se confirmó el pago.
async function marcarPago(turnoId, pagado) {
  await db.collection('turnosDecorNails').doc(turnoId).update({
    pagado,
    pagadoEn: pagado ? firebase.firestore.FieldValue.serverTimestamp() : null,
  });
}

function textoPagadoEn(t) {
  if (!t.pagadoEn || !t.pagadoEn.toDate) return '';
  const d = t.pagadoEn.toDate();
  return ` el ${d.getDate()}/${d.getMonth() + 1}`;
}

// Conecta "Confirmar pago" y "Deshacer" de una tarjeta de turno.
function conectarBotonesPago(div, t, alTerminar) {
  const btnConfirmar = div.querySelector('[data-confirmar]');
  if (btnConfirmar) {
    btnConfirmar.addEventListener('click', async () => {
      btnConfirmar.disabled = true;
      btnConfirmar.textContent = 'Guardando…';
      try {
        await marcarPago(t.id, true);
      } catch (e) {
        alert('No se pudo guardar el pago. Revisá la conexión y probá de nuevo.');
      }
      alTerminar();
    });
  }
  const btnDeshacer = div.querySelector('[data-deshacer]');
  if (btnDeshacer) {
    btnDeshacer.addEventListener('click', async () => {
      if (!confirm('¿Marcar este turno como no pagado?')) return;
      try {
        await marcarPago(t.id, false);
      } catch (e) {
        alert('No se pudo guardar. Revisá la conexión y probá de nuevo.');
      }
      alTerminar();
    });
  }
}

function tarjetaTurnoHTML(t) {
  return `
    <div class="fila-superior">
      <span class="hora">${String(t.horaInicio).padStart(2,'0')}:00</span>
      <span class="precio">$${t.precio.toLocaleString('es-AR')}</span>
    </div>
    <div class="servicio">${t.servicio}</div>
    <div class="cliente">${t.clienteNombre}</div>
    <div class="estado-pago">
      ${t.pagado
        ? `<span class="pago-ok">Pagado${textoPagadoEn(t)}</span>
           <button type="button" class="pago-deshacer" data-deshacer="${t.id}">Deshacer</button>`
        : `<button type="button" class="pago-confirmar" data-confirmar="${t.id}">Confirmar pago</button>`}
    </div>
    <div class="acciones">
      <a href="https://wa.me/${normalizarWhatsappAR(t.clienteWhatsapp)}" target="_blank" rel="noopener">WhatsApp</a>
      <button type="button" data-cancelar="${t.id}">Cancelar</button>
    </div>`;
}

async function renderizarHoy() {
  const hoy = new Date();
  const fechaStr = formatoFecha(hoy);
  document.getElementById('hoy-titulo').textContent = `Hoy — ${DIAS_SEMANA[hoy.getDay()]} ${hoy.getDate()} de ${MESES[hoy.getMonth()]}`;

  const elLista = document.getElementById('lista-hoy');
  const elTotal = document.getElementById('total-hoy');
  elLista.innerHTML = '<p style="color:var(--carbon-suave);font-size:14px;">Cargando…</p>';
  elTotal.classList.add('oculto');

  const snap = await db.collection('turnosDecorNails').where('fecha', '==', fechaStr).get();
  const turnos = [];
  snap.forEach(doc => turnos.push({ id: doc.id, ...doc.data() }));
  turnos.sort((a, b) => a.horaInicio - b.horaInicio);

  if (turnos.length === 0) {
    elLista.innerHTML = '<div class="vacio-admin">Todavía no hay turnos reservados para hoy.</div>';
    return;
  }

  elLista.innerHTML = '';
  let total = 0;
  turnos.forEach(t => {
    total += t.precio;
    const div = document.createElement('div');
    div.className = 'tarjeta-turno';
    div.innerHTML = tarjetaTurnoHTML(t);
    div.querySelector('button[data-cancelar]').addEventListener('click', () => cancelarTurno(fechaStr, t.id).then(renderizarHoy));
    conectarBotonesPago(div, t, renderizarHoy);
    elLista.appendChild(div);
  });

  elTotal.classList.remove('oculto');
  elTotal.innerHTML = `<span>Total del día</span><span>$${total.toLocaleString('es-AR')}</span>`;
}

// ------------------------------------------------------------------
// PAGOS
// ------------------------------------------------------------------
let fechaPagos = new Date();

function irAFechaPagos(d) {
  fechaPagos = d;
  document.getElementById('input-fecha-pagos').value = formatoFecha(d);
  renderizarPagos();
}

document.getElementById('btn-pagos-dia-anterior').addEventListener('click', () => {
  const d = new Date(fechaPagos); d.setDate(d.getDate() - 1); irAFechaPagos(d);
});
document.getElementById('btn-pagos-dia-siguiente').addEventListener('click', () => {
  const d = new Date(fechaPagos); d.setDate(d.getDate() + 1); irAFechaPagos(d);
});
document.getElementById('input-fecha-pagos').addEventListener('change', (e) => {
  if (e.target.value) irAFechaPagos(fechaDesdeInput(e.target.value));
});

async function renderizarPagos() {
  const fechaStr = formatoFecha(fechaPagos);
  document.getElementById('input-fecha-pagos').value = fechaStr;
  document.getElementById('pagos-titulo').textContent =
    `${DIAS_SEMANA[fechaPagos.getDay()]} ${fechaPagos.getDate()} de ${MESES[fechaPagos.getMonth()]}`;

  const elLista = document.getElementById('lista-pagos');
  const elResumen = document.getElementById('resumen-pagos');
  elLista.innerHTML = '<p style="color:var(--carbon-suave);font-size:14px;">Cargando…</p>';
  elResumen.innerHTML = '';

  const snap = await db.collection('turnosDecorNails').where('fecha', '==', fechaStr).get();
  const turnos = [];
  snap.forEach(doc => turnos.push({ id: doc.id, ...doc.data() }));
  turnos.sort((a, b) => a.horaInicio - b.horaInicio);

  if (turnos.length === 0) {
    elLista.innerHTML = '<div class="vacio-admin">No hay turnos ese día.</div>';
    return;
  }

  elLista.innerHTML = '';
  let cobrado = 0, pendiente = 0;
  turnos.forEach(t => {
    if (t.pagado) cobrado += t.precio; else pendiente += t.precio;
    const div = document.createElement('div');
    div.className = 'tarjeta-turno';
    div.innerHTML = tarjetaTurnoHTML(t);
    div.querySelector('button[data-cancelar]').addEventListener('click', () => cancelarTurno(fechaStr, t.id).then(renderizarPagos));
    conectarBotonesPago(div, t, renderizarPagos);
    elLista.appendChild(div);
  });

  elResumen.innerHTML = `
    <div class="total-dia"><span>Cobrado</span><span>$${cobrado.toLocaleString('es-AR')}</span></div>
    <div class="total-dia" style="background:var(--beige-suave);"><span>Pendiente</span><span>$${pendiente.toLocaleString('es-AR')}</span></div>
  `;
}

// ------------------------------------------------------------------
// GANANCIAS POR MES (suma los turnos del mes según el día del turno)
// ------------------------------------------------------------------
let mesGanancias = new Date();
mesGanancias.setDate(1);

function plata(n) { return `$${n.toLocaleString('es-AR')}`; }
function claveMes(y, m) { return `${y}-${String(m + 1).padStart(2, '0')}`; }
function nombreMes(y, m) {
  const n = MESES[m];
  return `${n.charAt(0).toUpperCase()}${n.slice(1)} ${y}`;
}

document.getElementById('btn-mes-anterior').addEventListener('click', () => {
  mesGanancias = new Date(mesGanancias.getFullYear(), mesGanancias.getMonth() - 1, 1);
  renderizarGanancias();
});
document.getElementById('btn-mes-siguiente').addEventListener('click', () => {
  mesGanancias = new Date(mesGanancias.getFullYear(), mesGanancias.getMonth() + 1, 1);
  renderizarGanancias();
});

async function renderizarGanancias() {
  const y = mesGanancias.getFullYear();
  const m = mesGanancias.getMonth();
  document.getElementById('ganancias-titulo').textContent = nombreMes(y, m);

  const elResumen = document.getElementById('resumen-mes');
  const elServicios = document.getElementById('ganancias-servicios');
  const elHistorial = document.getElementById('ganancias-historial');
  elResumen.innerHTML = '<p style="color:var(--carbon-suave);font-size:14px;">Cargando…</p>';
  elServicios.innerHTML = '';
  elHistorial.innerHTML = '';

  // Una sola consulta: desde el primer día de hace 5 meses hasta el último de este mes.
  const desde = formatoFecha(new Date(y, m - 5, 1));
  const hasta = formatoFecha(new Date(y, m + 1, 0));
  let turnos = [];
  try {
    const snap = await db.collection('turnosDecorNails')
      .where('fecha', '>=', desde).where('fecha', '<=', hasta).get();
    snap.forEach(doc => turnos.push({ id: doc.id, ...doc.data() }));
  } catch (e) {
    elResumen.innerHTML = '<div class="vacio-admin">No se pudieron cargar las ganancias. Revisá la conexión.</div>';
    return;
  }

  const porMes = {};
  turnos.forEach(t => {
    const k = t.fecha.slice(0, 7);
    if (!porMes[k]) porMes[k] = { cobrado: 0, pendiente: 0, pagados: 0, total: 0 };
    porMes[k].total += 1;
    if (t.pagado) { porMes[k].cobrado += t.precio; porMes[k].pagados += 1; }
    else porMes[k].pendiente += t.precio;
  });

  const actual = porMes[claveMes(y, m)] || { cobrado: 0, pendiente: 0, pagados: 0, total: 0 };
  elResumen.innerHTML = `
    <div class="ganancia-principal">
      <span>Cobrado en el mes</span>
      <strong>${plata(actual.cobrado)}</strong>
    </div>
    <div class="total-dia" style="background:var(--beige-suave);"><span>Falta cobrar</span><span>${plata(actual.pendiente)}</span></div>
    <p class="nota-ganancias">${actual.pagados} turnos pagados de ${actual.total} reservados.</p>`;

  const servicios = {};
  turnos.filter(t => t.pagado && t.fecha.startsWith(claveMes(y, m))).forEach(t => {
    if (!servicios[t.servicio]) servicios[t.servicio] = { cantidad: 0, cobrado: 0 };
    servicios[t.servicio].cantidad += 1;
    servicios[t.servicio].cobrado += t.precio;
  });
  const filas = Object.entries(servicios).sort((a, b) => b[1].cobrado - a[1].cobrado);
  elServicios.innerHTML = filas.length
    ? filas.map(([nombre, v]) => `
        <div class="fila-ganancia">
          <span>${nombre} <span class="cantidad">× ${v.cantidad}</span></span>
          <span>${plata(v.cobrado)}</span>
        </div>`).join('')
    : '<div class="vacio-admin">Todavía no hay pagos confirmados este mes.</div>';

  const meses = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - i, 1);
    const k = claveMes(d.getFullYear(), d.getMonth());
    meses.push({ nombre: nombreMes(d.getFullYear(), d.getMonth()), cobrado: (porMes[k] || {}).cobrado || 0 });
  }
  const maximo = Math.max(1, ...meses.map(x => x.cobrado));
  elHistorial.innerHTML = meses.map(x => `
    <div class="fila-historial">
      <div class="fila-ganancia"><span>${x.nombre}</span><span>${plata(x.cobrado)}</span></div>
      <div class="barra"><div class="barra-relleno" style="width:${Math.round(x.cobrado / maximo * 100)}%"></div></div>
    </div>`).join('');
}

// ------------------------------------------------------------------
// PRECIOS Y BLOQUEOS
// ------------------------------------------------------------------
function mensajeEn(el, texto, esError) {
  el.textContent = texto;
  el.classList.toggle('mensaje-ok', !esError);
  el.classList.remove('oculto');
  // Que el aviso quede a la vista aunque el botón esté al fondo de la pantalla.
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

async function renderizarAjustes() {
  await aplicarPreciosGuardados(db);
  pintarFormPrecios();
  renderizarBloqueos();
}

function pintarFormPrecios() {
  const form = document.getElementById('form-precios');
  form.innerHTML = SERVICIOS.map(s => `
    <div class="fila-precio">
      <label for="precio-${s.id}">${s.nombre}</label>
      <div class="campo-precio">
        <span aria-hidden="true">$</span>
        <input type="number" id="precio-${s.id}" data-servicio="${s.id}" inputmode="numeric" min="0" step="500" value="${s.precio}">
      </div>
    </div>`).join('') + `
    <button class="pago-confirmar" type="submit" id="btn-guardar-precios">Guardar precios</button>
    <p class="mensaje-error oculto" id="msg-precios" role="status"></p>`;
}

document.getElementById('form-precios').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const msg = document.getElementById('msg-precios');
  const btn = document.getElementById('btn-guardar-precios');
  const precios = {};
  for (const input of form.querySelectorAll('input[data-servicio]')) {
    const valor = Number(input.value);
    if (input.value === '' || !Number.isFinite(valor) || valor < 0) {
      mensajeEn(msg, 'Revisá los precios: hay uno vacío o con un número que no vale.', true);
      input.focus();
      return;
    }
    precios[input.dataset.servicio] = Math.round(valor);
  }
  btn.disabled = true;
  btn.textContent = 'Guardando…';
  try {
    await db.collection('configDecorNails').doc('precios').set({
      precios,
      actualizadoEn: firebase.firestore.FieldValue.serverTimestamp(),
    });
    SERVICIOS.forEach(s => { s.precio = precios[s.id]; });
    mensajeEn(msg, 'Precios guardados. Las clientas ya ven los nuevos.', false);
  } catch (err) {
    mensajeEn(msg, 'No se pudieron guardar. Revisá la conexión y probá de nuevo.', true);
  }
  btn.disabled = false;
  btn.textContent = 'Guardar precios';
});

document.getElementById('form-bloquear-dias').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('msg-bloqueo');
  const btn = document.getElementById('btn-bloquear-dias');
  const desdeStr = document.getElementById('bloqueo-desde').value;
  const hastaStr = document.getElementById('bloqueo-hasta').value || desdeStr;
  const motivo = document.getElementById('bloqueo-motivo').value.trim() || 'No atiendo';
  if (!desdeStr) { mensajeEn(msg, 'Elegí el día desde.', true); return; }
  if (hastaStr < desdeStr) { mensajeEn(msg, 'El día hasta tiene que ser igual o posterior al día desde.', true); return; }
  const desde = fechaDesdeInput(desdeStr);
  const hasta = fechaDesdeInput(hastaStr);
  if ((hasta - desde) / 86400000 > 92) { mensajeEn(msg, 'Bloqueá de a 3 meses como máximo.', true); return; }

  btn.disabled = true;
  btn.textContent = 'Bloqueando…';
  try {
    let dias = 0, ocupadas = 0;
    const batch = db.batch();
    for (let d = new Date(desde); d <= hasta; d.setDate(d.getDate() + 1)) {
      if (!HORARIO.diasHabiles.includes(d.getDay())) continue;
      const fechaStr = formatoFecha(d);
      const estado = await traerEstadoDiaCompleto(fechaStr);
      dias += 1;
      horasDelDia().forEach(h => {
        if (!estado[h]) batch.set(db.collection('franjasDecorNails').doc(idFranja(fechaStr, h)), { tipo: 'bloqueo', motivo });
        else if (estado[h].tipo === 'turno') ocupadas += 1;
      });
    }
    await batch.commit();
    mensajeEn(msg, dias === 0
      ? 'En esas fechas no hay días de atención.'
      : `Listo: ${dias === 1 ? '1 día bloqueado' : dias + ' días bloqueados'}.${ocupadas ? ` ${ocupadas === 1 ? '1 hora ya tenía turno y quedó' : ocupadas + ' horas ya tenían turno y quedaron'} igual.` : ''}`, false);
    renderizarBloqueos();
  } catch (err) {
    mensajeEn(msg, 'No se pudo bloquear. Revisá la conexión y probá de nuevo.', true);
  }
  btn.disabled = false;
  btn.textContent = 'Bloquear';
});

async function renderizarBloqueos() {
  const el = document.getElementById('lista-bloqueos');
  el.innerHTML = '<p style="color:var(--carbon-suave);font-size:14px;">Cargando…</p>';
  const hoyStr = formatoFecha(new Date());
  const porDia = {};
  try {
    const snap = await db.collection('franjasDecorNails').where('tipo', '==', 'bloqueo').get();
    snap.forEach(doc => {
      const [fecha, hora] = doc.id.split('_');
      if (fecha < hoyStr) return;
      if (!porDia[fecha]) porDia[fecha] = { horas: [], motivo: doc.data().motivo || '', refs: [] };
      porDia[fecha].horas.push(Number(hora));
      porDia[fecha].refs.push(doc.ref);
    });
  } catch (err) {
    el.innerHTML = '<div class="vacio-admin">No se pudieron cargar los bloqueos.</div>';
    return;
  }
  const fechas = Object.keys(porDia).sort();
  if (fechas.length === 0) {
    el.innerHTML = '<div class="vacio-admin">No hay días ni horas bloqueados de hoy en adelante.</div>';
    return;
  }
  const total = horasDelDia().length;
  el.innerHTML = '';
  fechas.forEach(fecha => {
    const b = porDia[fecha];
    b.horas.sort((x, y) => x - y);
    const d = fechaDesdeInput(fecha);
    const cuando = b.horas.length >= total ? 'Todo el día' : b.horas.map(h => `${String(h).padStart(2, '0')}:00`).join(', ');
    const div = document.createElement('div');
    div.className = 'fila-bloqueo';
    div.innerHTML = `
      <div>
        <strong>${DIAS_SEMANA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}</strong>
        <span>${cuando}${b.motivo ? ' · ' + b.motivo : ''}</span>
      </div>
      <button type="button" class="pago-deshacer">Desbloquear</button>`;
    div.querySelector('button').addEventListener('click', async () => {
      if (!confirm('¿Desbloquear este día? Las clientas van a poder reservar esas horas.')) return;
      const batch = db.batch();
      b.refs.forEach(r => batch.delete(r));
      await batch.commit();
      renderizarBloqueos();
    });
    el.appendChild(div);
  });
}

// ------------------------------------------------------------------
// Acceso con email y contraseña (Firebase Authentication)
// ------------------------------------------------------------------
const elVistaAcceso = document.getElementById('vista-acceso');
const elPanelAdmin = document.getElementById('panel-admin');
const elFormAcceso = document.getElementById('form-acceso');
const elInputEmail = document.getElementById('input-email');
const elInputClave = document.getElementById('input-clave');
const elBtnEntrar = document.getElementById('btn-entrar');
const elErrorAcceso = document.getElementById('error-acceso');

function mostrarMensajeAcceso(texto, esError = true) {
  elErrorAcceso.textContent = texto;
  elErrorAcceso.classList.toggle('mensaje-ok', !esError);
  elErrorAcceso.classList.remove('oculto');
}

function textoErrorLogin(codigo) {
  switch (codigo) {
    case 'auth/invalid-email': return 'Ese email no es válido.';
    case 'auth/too-many-requests': return 'Demasiados intentos. Esperá unos minutos y probá de nuevo.';
    case 'auth/network-request-failed': return 'Sin conexión. Revisá internet y probá de nuevo.';
    default: return 'Email o contraseña incorrectos.';
  }
}

function mostrarAcceso() {
  elPanelAdmin.classList.add('oculto');
  elVistaAcceso.classList.remove('oculto');
}

elFormAcceso.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = elInputEmail.value.trim();
  const clave = elInputClave.value;
  if (!email || !clave) {
    mostrarMensajeAcceso('Completá el email y la contraseña.');
    return;
  }
  elBtnEntrar.disabled = true;
  elBtnEntrar.textContent = 'Entrando…';
  elErrorAcceso.classList.add('oculto');
  try {
    await auth.signInWithEmailAndPassword(email, clave);
    elInputClave.value = '';
  } catch (err) {
    mostrarMensajeAcceso(textoErrorLogin(err.code));
  } finally {
    elBtnEntrar.disabled = false;
    elBtnEntrar.textContent = 'Entrar';
  }
});

document.getElementById('btn-olvide').addEventListener('click', async () => {
  const email = elInputEmail.value.trim();
  if (!email) {
    mostrarMensajeAcceso('Escribí tu email arriba y tocá de nuevo "Olvidé mi contraseña".');
    elInputEmail.focus();
    return;
  }
  try {
    await auth.sendPasswordResetEmail(email);
  } catch (err) {
    if (err.code === 'auth/invalid-email' || err.code === 'auth/network-request-failed') {
      mostrarMensajeAcceso(textoErrorLogin(err.code));
      return;
    }
  }
  mostrarMensajeAcceso('Si ese email tiene cuenta, te llegó un correo para crear una contraseña nueva.', false);
});

document.getElementById('btn-salir').addEventListener('click', () => auth.signOut());

// Al entrar (o al volver a abrir el panel con la sesión guardada) se
// comprueba que la cuenta sea la de Magali: otra cuenta no puede leer los
// turnos y se cierra sola.
auth.onAuthStateChanged(async (user) => {
  if (!user) {
    mostrarAcceso();
    return;
  }
  try {
    await db.collection('turnosDecorNails').where('fecha', '==', formatoFecha(new Date())).limit(1).get();
  } catch (err) {
    if (err.code === 'permission-denied') {
      await auth.signOut();
      mostrarMensajeAcceso('Esta cuenta no tiene acceso al panel.');
      return;
    }
  }
  elVistaAcceso.classList.add('oculto');
  elErrorAcceso.classList.add('oculto');
  elPanelAdmin.classList.remove('oculto');
  irAFecha(new Date());
});
