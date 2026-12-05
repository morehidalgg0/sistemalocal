import React, { useState, useMemo } from 'react';
import { Plus, Pencil, X, ArrowLeft, MessageCircle, Wrench, UserX, UserCheck, ChevronRight } from 'lucide-react';
import { estadoInfo, leerDetalle, totalItems, formatoMonto, telefonoWhatsApp, mostrarTelefono, num } from './Taller';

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
    facturado: entregadas.reduce((a, r) => a + num(r.total_presupuesto_pesos), 0),
  };
}

const vacio = { id: null, nombre: '', telefono: '', especialidad: '', notas: '', activo: true };

export default function PanelTecnicos({ tecnicos, reparaciones, perfil, setPerfil, onCambio, onAbrirOrden, onNuevaOrden }) {
  const [modal, setModal] = useState(null); // técnico que se está cargando o editando
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [verBajas, setVerBajas] = useState(false);
  const [filtroPerfil, setFiltroPerfil] = useState('todos');

  const ordenesDe = (nombre) => reparaciones.filter(r => (r.tecnico_asignado || '').trim() === (nombre || '').trim());

  // Técnicos que aparecen en órdenes pero no están cargados (ej. si la API no respondió)
  const lista = useMemo(() => {
    const conocidos = new Set(tecnicos.map(t => t.nombre));
    const sueltos = [...new Set(reparaciones.map(r => (r.tecnico_asignado || '').trim()).filter(n => n && !conocidos.has(n)))]
      .map(nombre => ({ id: null, nombre, telefono: '', especialidad: '', notas: '', activo: true, sinFicha: true }));
    return [...tecnicos, ...sueltos];
  }, [tecnicos, reparaciones]);

  const activos = lista.filter(t => t.activo !== false);
  const bajas = lista.filter(t => t.activo === false);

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
              ['Facturado', formatoMonto(st.facturado, 'ARS'), 'text-emerald-400'],
            ].map(([l, v, c]) => (
              <div key={l} className="bg-slate-800/50 border border-slate-800 rounded-xl p-3">
                <div className="text-[10px] uppercase text-slate-500">{l}</div>
                <div className={`text-lg font-bold font-mono ${c}`}>{v}</div>
              </div>
            ))}
          </div>
        </div>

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
