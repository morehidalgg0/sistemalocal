import React, { useEffect, useState } from 'react';
import { Receipt, X, Plus, Trash2, Printer, CheckCircle2 } from 'lucide-react';

// Ventana para emitir una factura electrónica (ARCA).
// inicial: { origen, origen_id, cliente_nombre, concepto, items: [{descripcion, cantidad, precio}] }
const inputCls = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white';
const labelCls = 'block text-xs font-semibold text-slate-300 uppercase mb-1';
const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const imprimirFactura = (id) => window.open(`/api/arca/facturas/${id}/imprimir`, '_blank');

export default function FacturarModal({ inicial, onClose, onEmitida }) {
  const [cfg, setCfg] = useState(null);
  const [form, setForm] = useState(() => ({
    cliente_nombre: inicial?.cliente_nombre || '',
    doc_tipo: '99',
    doc_nro: '',
    cliente_condicion_iva: 'Consumidor Final',
    cliente_domicilio: '',
    concepto: inicial?.concepto || 1,
    items: (inicial?.items && inicial.items.length ? inicial.items : [{ descripcion: '', cantidad: 1, precio: '' }])
      .map(i => ({ iva: 21, ...i, precio: i.precio === '' ? '' : Math.round((Number(i.precio) || 0) * 100) / 100 })),
  }));
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [emitida, setEmitida] = useState(null);

  useEffect(() => {
    fetch('/api/arca/config').then(r => r.json()).then(setCfg).catch(() => setCfg({}));
  }, []);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setItem = (idx, k, v) => setForm(f => ({ ...f, items: f.items.map((i, j) => (j === idx ? { ...i, [k]: v } : i)) }));
  const total = form.items.reduce((s, i) => s + (Number(i.cantidad) || 1) * (Number(i.precio) || 0), 0);
  const esRI = cfg?.condicion_iva === 'Responsable Inscripto';
  const letra = !cfg ? '' : !esRI ? 'C' : ['Responsable Inscripto', 'Monotributista'].includes(form.cliente_condicion_iva) ? 'A' : 'B';
  const pideDoc = cfg && cfg.monto_identificacion > 0 && total >= cfg.monto_identificacion && form.doc_tipo === '99';

  const emitir = async () => {
    setError('');
    setEnviando(true);
    try {
      const r = await fetch('/api/arca/facturas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, origen: inicial?.origen || 'manual', origen_id: inicial?.origen_id ?? null }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'No se pudo emitir la factura');
      setEmitida(d.factura);
      if (onEmitida) onEmitida(d.factura);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm overflow-y-auto p-2 sm:p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full mx-auto my-2 sm:my-8 p-4 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 gap-2">
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Receipt className="w-5 h-5 text-indigo-400" />
            {emitida ? 'Factura emitida' : `Emitir factura ${letra}`}
          </h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white p-1"><X className="w-5 h-5" /></button>
        </div>

        {!cfg ? (
          <div className="text-slate-400 text-sm py-6 text-center">Cargando…</div>
        ) : emitida ? (
          <div className="space-y-4 text-center py-4">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <div className="text-white text-lg font-bold">
              {emitida.tipo} {String(emitida.punto_venta).padStart(5, '0')}-{String(emitida.numero).padStart(8, '0')}
            </div>
            <div className="text-slate-300">{pesos(emitida.importe_total)}</div>
            {emitida.cae ? (
              <div className="text-sm text-emerald-400">Autorizada por ARCA · CAE {emitida.cae}</div>
            ) : (
              <div className="text-sm text-amber-400">Modo Demo: no tiene validez fiscal.</div>
            )}
            <div className="flex justify-center gap-2">
              <button onClick={() => imprimirFactura(emitida.id)} className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl">
                <Printer className="w-4 h-4" /> Ver / imprimir
              </button>
              <button onClick={onClose} className="px-4 py-2.5 text-slate-300 text-sm">Cerrar</button>
            </div>
          </div>
        ) : (
          <>
            {cfg.modo === 'demo' && (
              <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                Estás en <b>modo Demo</b>: la factura sale de prueba y no se informa a ARCA. Para facturar de verdad, completá el apartado <b>Facturación ARCA</b>.
              </div>
            )}
            {cfg.modo === 'homologacion' && (
              <div className="text-xs text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded-xl px-3 py-2">
                Modo <b>Homologación</b> (pruebas de ARCA): la factura no tiene validez fiscal.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className={labelCls}>Cliente</label>
                <input className={inputCls} value={form.cliente_nombre} onChange={e => set('cliente_nombre', e.target.value)} placeholder="Consumidor Final" />
              </div>
              <div>
                <label className={labelCls}>Condición frente al IVA</label>
                <select className={inputCls} value={form.cliente_condicion_iva}
                  onChange={e => {
                    const v = e.target.value;
                    setForm(f => ({ ...f, cliente_condicion_iva: v, doc_tipo: ['Responsable Inscripto', 'Monotributista', 'Exento'].includes(v) ? 'CUIT' : f.doc_tipo }));
                  }}>
                  <option>Consumidor Final</option>
                  <option>Responsable Inscripto</option>
                  <option>Monotributista</option>
                  <option>Exento</option>
                </select>
              </div>
              <div className="grid grid-cols-[6.5rem_1fr] gap-2">
                <div>
                  <label className={labelCls}>Documento</label>
                  <select className={inputCls} value={form.doc_tipo} onChange={e => set('doc_tipo', e.target.value)}>
                    <option value="99">Sin datos</option>
                    <option value="DNI">DNI</option>
                    <option value="CUIT">CUIT</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Número</label>
                  <input className={inputCls} inputMode="numeric" disabled={form.doc_tipo === '99'} value={form.doc_tipo === '99' ? '' : form.doc_nro}
                    onChange={e => set('doc_nro', e.target.value)} placeholder={form.doc_tipo === 'CUIT' ? '20123456789' : form.doc_tipo === 'DNI' ? '30111222' : '—'} />
                </div>
              </div>
              {form.cliente_condicion_iva !== 'Consumidor Final' && (
                <div className="sm:col-span-2">
                  <label className={labelCls}>Domicilio del cliente</label>
                  <input className={inputCls} value={form.cliente_domicilio} onChange={e => set('cliente_domicilio', e.target.value)} />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className={labelCls}>¿Qué se factura?</label>
                <div className="grid grid-cols-3 rounded-xl border border-slate-700 overflow-hidden text-xs font-semibold">
                  {[[1, 'Productos'], [2, 'Servicios'], [3, 'Los dos']].map(([id, l]) => (
                    <button key={id} type="button" onClick={() => set('concepto', id)}
                      className={`px-2 py-2 ${form.concepto === id ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-slate-200'}`}>{l}</button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-300 uppercase">Detalle (precios finales en pesos, con IVA incluido)</div>
              {form.items.map((i, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_3.5rem_6.5rem_auto] sm:grid-cols-[1fr_4rem_8rem_5rem_auto] gap-2 items-center">
                  <input className={inputCls} value={i.descripcion} onChange={e => setItem(idx, 'descripcion', e.target.value)} placeholder="Descripción" />
                  <input className={inputCls + ' text-center'} inputMode="numeric" value={i.cantidad} onChange={e => setItem(idx, 'cantidad', e.target.value)} title="Cantidad" />
                  <input className={inputCls + ' text-right'} inputMode="decimal" value={i.precio} onChange={e => setItem(idx, 'precio', e.target.value)} placeholder="$ precio" />
                  {esRI && (
                    <select className={inputCls + ' hidden sm:block'} value={i.iva} onChange={e => setItem(idx, 'iva', Number(e.target.value))} title="IVA">
                      <option value={21}>21%</option><option value={10.5}>10,5%</option><option value={0}>Exento</option>
                    </select>
                  )}
                  {!esRI && <span className="hidden sm:block" />}
                  <button type="button" onClick={() => set('items', form.items.filter((_, j) => j !== idx))} disabled={form.items.length === 1}
                    className="p-2 text-slate-500 hover:text-rose-400 disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
              <button type="button" onClick={() => set('items', [...form.items, { descripcion: '', cantidad: 1, precio: '', iva: 21 }])}
                className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"><Plus className="w-3.5 h-3.5" /> Agregar renglón</button>
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 pt-3">
              <span className="text-slate-400 text-sm">Total</span>
              <span className="text-xl font-bold text-white font-mono">{pesos(total)}</span>
            </div>

            {pideDoc && (
              <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                Desde {pesos(cfg.monto_identificacion)} ARCA pide identificar al comprador: cargá su DNI o CUIT.
              </div>
            )}
            {error && <div className="text-sm text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">{error}</div>}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="px-4 py-2 text-slate-400 text-sm">Cancelar</button>
              <button type="button" onClick={emitir} disabled={enviando || total <= 0}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 text-white text-sm font-semibold rounded-xl">
                <Receipt className="w-4 h-4" /> {enviando ? 'Pidiendo autorización a ARCA…' : `Emitir factura ${letra}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
