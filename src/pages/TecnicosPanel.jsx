import React, { useState, useMemo } from 'react';
import { Plus, Pencil, X, ArrowLeft, MessageCircle, Wrench, UserX, UserCheck, ChevronRight, Trophy } from 'lucide-react';
import { estadoInfo, leerDetalle, totalItems, formatoMonto, telefonoWhatsApp, mostrarTelefono, num, tecnicosDe } from './Taller';

// Cantidades que pueden ser partes (ej. 1,5 arreglos cuando se comparten)
const fmtCant = (n) => (Number.isInteger(n) ? String(n) : n.toLocaleString('es-AR', { maximumFractionDigits: 1 }));

const CERRADAS = ['Entregado y Cobrado', 'Rechazado'];
const enCurso = (r) => !CERRADAS.includes(r.estado);

const inputCls = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white';
const labelCls = 'block text-xs font-semibold text-slate-300 uppercase mb-1';

const iniciales = (nombre) => String(nombre || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();

// Estadísticas de un técnico a partir de sus órdenes
function resumen(ordenes) {
  const entregadas = ordenes.filter(r => r.estado === 'Entregado y Cobrado');
  return {
    total: ordenes.length,
    enCurso: ordenes.filter(enCurso).length,
    entregadas: entregadas.length,
    facturado: entregadas.reduce((a, r) => a + num(r.total_presupuesto_pesos) / Math.max(1, tecnicosDe(r).length), 0),
  };
}

const vacio = { id: null, nombre: '', telefono: '', especialidad: '', notas: '', activo: true };

// ===================== Gráfico de arreglos por técnico =====================
const COLORES = ['#f59e0b', '#38bdf8', '#34d399', '#a78bfa', '#f472b6', '#fb7185', '#facc15', '#2dd4bf', '#94a3b8'];
// Cuentan los arreglos confirmados: aprobados, listos o entregados (no presupuestos sin aceptar ni rechazados).
const CONFIRMADOS = ['En Taller', 'Listo para Retirar', 'Entregado y Cobrado'];

function delPeriodo(r, periodo) {
  if (periodo === 'todo') return true;
  const d = r.fecha_ingreso ? new Date(r.fecha_ingreso) : null;
  if (!d || isNaN(d)) return false;
  const hoy = new Date();
  return d.getFullYear() === hoy.getFullYear() && d.getMonth() === hoy.getMonth();
}

// Reparto de arreglos confirmados del período: [{ nombre, cantidad, pct, color }] de mayor a menor
function reparto(reparaciones, nombres, periodo) {
  const cuenta = {};
  for (const r of reparaciones) {
    if (!CONFIRMADOS.includes(r.estado) || !delPeriodo(r, periodo)) continue;
    // Si varios técnicos comparten el arreglo, cada uno se lleva una parte igual.
    const nombresOrden = tecnicosDe(r).length ? tecnicosDe(r) : ['Sin técnico'];
    for (const n of nombresOrden) cuenta[n] = (cuenta[n] || 0) + 1 / nombresOrden.length;
  }
  const total = Math.round(Object.values(cuenta).reduce((a, b) => a + b, 0) * 100) / 100;
  const todos = [...new Set([...nombres, ...Object.keys(cuenta)])];
  return {
    total,
    filas: todos
      .map(nombre => ({ nombre, cantidad: cuenta[nombre] || 0 }))
      .sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre))
      .map((f, i) => ({ ...f, pct: total ? (f.cantidad / total) * 100 : 0, color: COLORES[i % COLORES.length] })),
  };
}

function Torta({ filas, total, size = 'w-44 h-44', resaltar = null, centro, subcentro }) {
  const R = 52;
  const C = 2 * Math.PI * R;
  let acumulado = 0;
  return (
    <div className={`relative ${size} shrink-0`}>
      <svg viewBox="0 0 128 128" className="w-full h-full">
        <circle r={R} cx="64" cy="64" fill="none" style={{ stroke: "rgb(var(--np-slate-800))" }} strokeWidth="18" />
        {total > 0 && filas.filter(f => f.cantidad > 0).map(f => {
          const len = (f.cantidad / total) * C;
          const seg = (
            <circle key={f.nombre} r={R} cx="64" cy="64" fill="none"
              stroke={f.color}
              strokeOpacity={resaltar && resaltar !== f.nombre ? 0.18 : 1}
              strokeWidth="18"
              strokeDasharray={`${len} ${C - len}`}
              strokeDashoffset={-acumulado}
              transform="rotate(-90 64 64)" />
          );
          acumulado += len;
          return seg;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <div className="text-2xl font-bold text-white font-mono leading-none">{centro}</div>
        {subcentro && <div className="text-[10px] uppercase text-slate-500 mt-1">{subcentro}</div>}
      </div>
    </div>
  );
}

function SelectorPeriodo({ periodo, setPeriodo }) {
  return (
    <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs font-semibold shrink-0">
      {[['mes', 'Este mes'], ['todo', 'Todo']].map(([id, l]) => (
        <button key={id} type="button" onClick={() => setPeriodo(id)}
          className={`px-3 py-1.5 ${periodo === id ? 'bg-amber-600 text-white' : 'bg-slate-900 text-slate-400'}`}>{l}</button>
      ))}
    </div>
  );
}

export default function PanelTecnicos({ tecnicos, reparaciones, perfil, setPerfil, onCambio, onAbrirOrden, onNuevaOrden }) {
  const [modal, setModal] = useState(null); // técnico que se está cargando o editando
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [verBajas, setVerBajas] = useState(false);
  const [filtroPerfil, setFiltroPerfil] = useState('todos');
  const [periodo, setPeriodo] = useState('mes');

  const ordenesDe = (nombre) => reparaciones.filter(r => tecnicosDe(r).includes((nombre || '').trim()));

  // Técnicos que aparecen en órdenes pero no están cargados (ej. si la API no respondió)
  const lista = useMemo(() => {
    const conocidos = new Set(tecnicos.map(t => t.nombre));
    const sueltos = [...new Set(reparaciones.flatMap(r => tecnicosDe(r)).filter(n => n && !conocidos.has(n)))]
      .map(nombre => ({ id: null, nombre, telefono: '', especialidad: '', notas: '', activo: true, sinFicha: true }));
    return [...tecnicos, ...sueltos];
  }, [tecnicos, reparaciones]);

  const activos = lista.filter(t => t.activo !== false);
  const bajas = lista.filter(t => t.activo === false);
  const graf = reparto(reparaciones, activos.map(t => t.nombre), periodo);
  const textoPeriodo = periodo === 'mes'
    ? new Date().toLocaleDateString('es-AR', { month: 'long' })
    : 'en total';

  const guardar = async (e) => {
    e.preventDefault();
    if (!modal.nombre.trim()) { setError('Poné el nombre del técnico.'); return; }
    setGuardando(true);
    setError('');
    try {
      const res = await fetch(modal.id ? `/api/tecnicos/${modal.id}` : '/api/tecnicos', {
        method: modal.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(modal),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'error');
      if (perfil && modal.id && perfil !== modal.nombre) setPerfil(modal.nombre);
      setModal(null);
      onCambio();
    } catch (err) {
      setError(/unique|duplicad/i.test(err.message) ? 'Ya hay un técnico con ese nombre.' : 'No se pudo guardar. Probá de nuevo.');
    } finally {
      setGuardando(false);
    }
  };

  const darDeBaja = async (t) => {
    if (!window.confirm(`¿Dar de baja a ${t.nombre}? Deja de aparecer al crear presupuestos, pero se guardan sus arreglos.`)) return;
    await fetch(`/api/tecnicos/${t.id}`, { method: 'DELETE' }).catch(() => {});
    setModal(null);
    setPerfil(null);
    onCambio();
  };

  const reactivar = async (t) => {
    await fetch(`/api/tecnicos/${t.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...t, activo: true }),
    }).catch(() => {});
    onCambio();
  };

  // ---------- Perfil de un técnico ----------
  const tecnico = perfil ? lista.find(t => t.nombre === perfil) || { nombre: perfil, sinFicha: true } : null;

  if (tecnico) {
    const ordenes = ordenesDe(tecnico.nombre)
      .sort((a, b) => (new Date(b.fecha_ingreso || 0) - new Date(a.fecha_ingreso || 0)) || (b.id - a.id));
    const st = resumen(ordenes);
    const visibles = ordenes.filter(r =>
      filtroPerfil === 'todos' ? true : filtroPerfil === 'curso' ? enCurso(r) : !enCurso(r));
    const wa = telefonoWhatsApp(tecnico.telefono);

    return (
      <div className="space-y-4">
        <button onClick={() => setPerfil(null)} className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" /> Todos los técnicos
        </button>

        {/* Ficha */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-14 h-14 shrink-0 rounded-2xl bg-amber-500/15 text-amber-300 flex items-center justify-center text-lg font-bold">
                {iniciales(tecnico.nombre)}
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-bold text-white break-words">
                  {tecnico.nombre}
                  {tecnico.activo === false && <span className="ml-2 text-xs font-semibold text-rose-400">(dado de baja)</span>}
                </h2>
                {tecnico.especialidad && <p className="text-sm text-amber-300/90">{tecnico.especialidad}</p>}
                {tecnico.telefono && <p className="text-xs text-slate-400">{tecnico.telefono}</p>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {wa && (
                <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg">
                  <MessageCircle className="w-4 h-4" /> WhatsApp
                </a>
              )}
              {tecnico.id && (
                <button onClick={() => { setError(''); setModal({ ...vacio, ...tecnico }); }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg">
                  <Pencil className="w-3.5 h-3.5" /> Editar perfil
                </button>
              )}
              {tecnico.activo !== false && (
                <button onClick={() => onNuevaOrden(tecnico.nombre)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold rounded-lg">
                  <Plus className="w-4 h-4" /> Nuevo presupuesto
                </button>
              )}
            </div>
          </div>
          {tecnico.notas && <p className="text-sm text-slate-300 bg-slate-800/50 border border-slate-800 rounded-xl p-3">{tecnico.notas}</p>}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['Arreglos', st.total, 'text-white'],
              ['En curso', st.enCurso, 'text-amber-400'],
              ['Entregados', st.entregadas, 'text-emerald-400'],
              ['Facturado (su parte)', formatoMonto(st.facturado, 'ARS'), 'text-emerald-400'],
            ].map(([l, v, c]) => (
              <div key={l} className="bg-slate-800/50 border border-slate-800 rounded-xl p-3">
                <div className="text-[10px] uppercase text-slate-500">{l}</div>
                <div className={`text-lg font-bold font-mono ${c}`}>{v}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Su parte de los arreglos */}
        {(() => {
          const fila = graf.filas.find(f => f.nombre === tecnico.nombre) || { cantidad: 0, pct: 0, color: COLORES[0] };
          const puesto = graf.filas.findIndex(f => f.nombre === tecnico.nombre) + 1;
          return (
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="font-bold text-white">Su parte de los arreglos</h3>
                <SelectorPeriodo periodo={periodo} setPeriodo={setPeriodo} />
              </div>
              <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
                <Torta filas={graf.filas} total={graf.total} size="w-32 h-32" resaltar={tecnico.nombre}
                  centro={`${Math.round(fila.pct)}%`} subcentro={textoPeriodo} />
                <div className="text-center sm:text-left space-y-1">
                  {graf.total === 0 ? (
                    <p className="text-sm text-slate-400">Todavía no hay arreglos confirmados {periodo === 'mes' ? 'este mes' : ''}.</p>
                  ) : (
                    <>
                      <p className="text-sm text-slate-300">
                        Hizo <strong className="text-white">{fmtCant(fila.cantidad)}</strong> de <strong className="text-white">{graf.total}</strong> arreglos {periodo === 'mes' ? 'este mes' : 'en total'}.
                      </p>
                      {fila.cantidad > 0 && puesto > 0 && (
                        <p className={`text-sm font-semibold inline-flex items-center gap-1.5 ${puesto === 1 ? 'text-amber-400' : 'text-slate-400'}`}>
                          {puesto === 1 && <Trophy className="w-4 h-4" />}
                          {puesto === 1 ? '¡Es el que más arreglos hizo!' : `Puesto ${puesto} de ${graf.filas.filter(f => f.cantidad > 0).length}`}
                        </p>
                      )}
                    </>
                  )}
                  <p className="text-[11px] text-slate-500">Cuentan los arreglos aprobados, listos y entregados. Los compartidos se reparten en partes iguales.</p>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Arreglos en detalle */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-white flex items-center gap-2"><Wrench className="w-4 h-4 text-amber-400" /> Arreglos</h3>
            <div className="flex gap-1.5">
              {[['todos', 'Todos'], ['curso', 'En curso'], ['cerrados', 'Terminados']].map(([id, l]) => (
                <button key={id} onClick={() => setFiltroPerfil(id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${filtroPerfil === id ? 'bg-amber-600 text-white border-amber-500' : 'bg-slate-900 text-slate-400 border-slate-800'}`}>
                  {l}
                </button>
              ))}
            </div>
          </div>

          {visibles.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No hay arreglos en esta lista.</p>
          ) : (
            <div className="space-y-2">
              {visibles.map(r => {
                const det = leerDetalle(r);
                const est = estadoInfo(r.estado);
                return (
                  <button key={r.id} onClick={() => onAbrirOrden(r)}
                    className="w-full text-left bg-slate-800/40 hover:bg-slate-800/80 border border-slate-800 rounded-xl p-3 transition">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-white text-sm break-words">{r.equipo}</div>
                        <div className="text-xs text-slate-400 break-words">
                          {r.cliente_nombre}
                          {r.fecha_ingreso && ` · ${new Date(r.fecha_ingreso).toLocaleDateString('es-AR')}`}
                        </div>
                      </div>
                      <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${est.color}`}>{est.label}</span>
                    </div>
                    {tecnicosDe(r).length > 1 && (
                      <div className="mt-1 text-[11px] text-amber-300/80">Compartido con: {tecnicosDe(r).filter(t => t !== tecnico.nombre).join(', ')}</div>
                    )}
                    <div className="mt-2 text-xs text-slate-300"><strong>Falla:</strong> {r.problema_reportado}</div>
                    {r.diagnostico_tecnico && <div className="text-xs text-slate-400"><strong>Diagnóstico:</strong> {r.diagnostico_tecnico}</div>}
                    {det.items.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                        {det.items.map((i, idx) => <span key={idx}>{i.descripcion || 'Ítem'}: {formatoMonto(num(i.precio) * (num(i.cantidad) || 1), det.moneda)}</span>)}
                      </div>
                    )}
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-sm font-bold font-mono text-white">{formatoMonto(totalItems(det.items), det.moneda)}</span>
                      <span className="text-[11px] text-slate-500 inline-flex items-center">Ver / editar <ChevronRight className="w-3.5 h-3.5" /></span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {modal && <ModalTecnico modal={modal} setModal={setModal} guardar={guardar} guardando={guardando} error={error} darDeBaja={darDeBaja} />}
      </div>
    );
  }

  // ---------- Lista de técnicos ----------
  const tarjeta = (t) => {
    const st = resumen(ordenesDe(t.nombre));
    return (
      <div key={t.id ?? t.nombre} className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3 min-w-0">
        <button onClick={() => setPerfil(t.nombre)} className="flex items-center gap-3 text-left min-w-0">
          <div className="w-11 h-11 shrink-0 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center font-bold">
            {iniciales(t.nombre)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-bold text-white truncate">{t.nombre}</div>
            <div className="text-xs text-slate-400 truncate">{t.especialidad || (t.sinFicha ? 'Sin perfil cargado' : 'Sin especialidad')}</div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
        </button>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="bg-slate-800/50 rounded-lg py-1.5"><div className="text-[10px] text-slate-500 uppercase">Arreglos</div><div className="font-bold text-white">{st.total}</div></div>
          <div className="bg-slate-800/50 rounded-lg py-1.5"><div className="text-[10px] text-slate-500 uppercase">En curso</div><div className="font-bold text-amber-400">{st.enCurso}</div></div>
          <div className="bg-slate-800/50 rounded-lg py-1.5"><div className="text-[10px] text-slate-500 uppercase">Entregados</div><div className="font-bold text-emerald-400">{st.entregadas}</div></div>
        </div>
        {t.activo === false && t.id && (
          <button onClick={() => reactivar(t)} className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-400 hover:underline">
            <UserCheck className="w-3.5 h-3.5" /> Volver a activar
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-400">Tocá un técnico para ver su perfil y sus arreglos.</p>
        <button onClick={() => { setError(''); setModal({ ...vacio }); }}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold rounded-xl">
          <Plus className="w-4 h-4" /> Agregar técnico
        </button>
      </div>

      {/* Gráfico: porcentaje de arreglos de cada técnico */}
      {activos.length > 0 && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="font-bold text-white flex items-center gap-2"><Trophy className="w-4 h-4 text-amber-400" /> Arreglos por técnico</h3>
            <SelectorPeriodo periodo={periodo} setPeriodo={setPeriodo} />
          </div>
          {graf.total === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Todavía no hay arreglos confirmados {periodo === 'mes' ? 'este mes' : ''}.
              {periodo === 'mes' && <> <button onClick={() => setPeriodo('todo')} className="text-amber-400 hover:underline">Ver todo</button></>}
            </p>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-5 sm:gap-8">
              <Torta filas={graf.filas} total={graf.total} centro={graf.total} subcentro={`arreglos ${textoPeriodo}`} />
              <div className="w-full space-y-2">
                {graf.filas.map((f, i) => (
                  <button key={f.nombre} onClick={() => setPerfil(f.nombre)} className="w-full text-left group">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ background: f.color }} />
                        <span className="text-slate-200 truncate group-hover:underline">{f.nombre}</span>
                        {i === 0 && f.cantidad > 0 && <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                      </span>
                      <span className="font-mono text-slate-300 shrink-0">{fmtCant(f.cantidad)} · <strong className="text-white">{Math.round(f.pct)}%</strong></span>
                    </div>
                    <div className="h-1.5 bg-slate-800 rounded-full mt-1 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${f.pct}%`, background: f.color }} />
                    </div>
                  </button>
                ))}
                <p className="text-[11px] text-slate-500 pt-1">Cuentan los arreglos aprobados, listos y entregados. Los compartidos se reparten en partes iguales.</p>
              </div>
            </div>
          )}
        </div>
      )}

      {activos.length === 0 ? (
        <p className="text-sm text-slate-500 py-8 text-center bg-slate-900/60 border border-slate-800 rounded-2xl">Todavía no hay técnicos cargados.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">{activos.map(tarjeta)}</div>
      )}

      {bajas.length > 0 && (
        <div className="space-y-3">
          <button onClick={() => setVerBajas(v => !v)} className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white">
            <UserX className="w-3.5 h-3.5" /> {verBajas ? 'Ocultar' : 'Ver'} técnicos dados de baja ({bajas.length})
          </button>
          {verBajas && <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 opacity-70">{bajas.map(tarjeta)}</div>}
        </div>
      )}

      {modal && <ModalTecnico modal={modal} setModal={setModal} guardar={guardar} guardando={guardando} error={error} darDeBaja={darDeBaja} />}
    </div>
  );
}

function ModalTecnico({ modal, setModal, guardar, guardando, error, darDeBaja }) {
  const wa = telefonoWhatsApp(modal.telefono);
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm overflow-y-auto p-2 sm:p-4">
      <form onSubmit={guardar} className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full mx-auto my-4 sm:my-12 p-4 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-lg font-bold text-white">{modal.id ? 'Editar técnico' : 'Nuevo técnico'}</h2>
          <button type="button" onClick={() => setModal(null)} className="text-slate-400 hover:text-white p-1"><X className="w-5 h-5" /></button>
        </div>
        <div>
          <label className={labelCls}>Nombre *</label>
          <input value={modal.nombre} onChange={e => setModal({ ...modal, nombre: e.target.value })} placeholder="ej. Rosario Técnica" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>WhatsApp</label>
          <input type="tel" inputMode="tel" value={modal.telefono || ''} onChange={e => setModal({ ...modal, telefono: e.target.value })} placeholder="ej. 223 512-3456" className={inputCls} />
          {modal.telefono && (
            <p className={`text-[11px] mt-1 ${wa ? 'text-emerald-400' : 'text-rose-400'}`}>
              {wa ? mostrarTelefono(wa) : 'Número incompleto: poné el código de área.'}
            </p>
          )}
        </div>
        <div>
          <label className={labelCls}>Especialidad</label>
          <input value={modal.especialidad || ''} onChange={e => setModal({ ...modal, especialidad: e.target.value })} placeholder="ej. Pantallas y baterías de iPhone" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Notas</label>
          <textarea rows={3} value={modal.notas || ''} onChange={e => setModal({ ...modal, notas: e.target.value })} placeholder="ej. Trabaja de lunes a viernes, demora 48 hs" className={inputCls} />
        </div>
        {error && <div className="text-sm text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">{error}</div>}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
          {modal.id && modal.activo !== false ? (
            <button type="button" onClick={() => darDeBaja(modal)} className="text-xs font-semibold text-rose-400 hover:underline inline-flex items-center gap-1">
              <UserX className="w-3.5 h-3.5" /> Dar de baja
            </button>
          ) : <span />}
          <div className="flex gap-2">
            <button type="button" onClick={() => setModal(null)} className="px-4 py-2 text-slate-400 text-sm">Cancelar</button>
            <button type="submit" disabled={guardando} className="bg-amber-600 hover:bg-amber-500 text-white font-semibold px-5 py-2 rounded-xl text-sm disabled:opacity-50">Guardar</button>
          </div>
        </div>
      </form>
    </div>
  );
}
