import fallbackData from "../data/fallbackData";
import React, { useState, useEffect } from 'react';
import { Smartphone, Plus, Search, Filter, Battery, ShieldAlert, CheckCircle, Tag, Edit2, Trash2, X, MessageCircle } from 'lucide-react';
import { telefonoWhatsApp } from './Taller';

const ORIGENES_FIJOS = ['Lucas Moroni', 'Victor Diaz', 'Garden', 'Stock'];

export default function Dispositivos({ config, onDataChange }) {
  const [dispositivos, setDispositivos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterEstado, setFilterEstado] = useState('ALL');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [dragIndex, setDragIndex] = useState(null);
  const [overIndex, setOverIndex] = useState(null);

  const parseExtras = (v) => {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') {
      try {
        const arr = JSON.parse(v);
        return Array.isArray(arr) ? arr : [];
      } catch {
        return [];
      }
    }
    return [];
  };

  const [proveedoresExtra, setProveedoresExtra] = useState(() => parseExtras(config?.proveedores_extra));

  useEffect(() => {
    setProveedoresExtra(parseExtras(config?.proveedores_extra));
  }, [config?.proveedores_extra]);

  const origenes = [...ORIGENES_FIJOS, ...proveedoresExtra.filter(p => !ORIGENES_FIJOS.includes(p))];

  const guardarProveedorExtra = async () => {
    const nombre = formData.proveedor.trim();
    if (!nombre) return;
    const nuevos = [...new Set([...proveedoresExtra, nombre])];
    setProveedoresExtra(nuevos);
    setFormData({ ...formData, proveedor: nombre });
    try {
      await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proveedores_extra: JSON.stringify(nuevos) })
      });
    } catch (err) {
      console.warn("No se pudo guardar el proveedor en el servidor:", err);
    }
    if (onDataChange) onDataChange();
  };

  const eliminarProveedorExtra = async (nombre) => {
    const nuevos = proveedoresExtra.filter(p => p !== nombre);
    setProveedoresExtra(nuevos);
    if (formData.proveedor === nombre) setFormData({ ...formData, proveedor: 'Garden' });
    try {
      await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proveedores_extra: JSON.stringify(nuevos) })
      });
    } catch (err) {
      console.warn("No se pudo quitar el proveedor en el servidor:", err);
    }
    if (onDataChange) onDataChange();
  };

  const dolarCotiz = parseFloat(config?.dolar_blue || 1480);

  const initialForm = {
    modelo: '',
    color: '',
    capacidad: '128GB',
    bateria: 100,
    imei: '',
    condicion: 'Usado Impecable',
    costo_usd: '',
    costo_reparacion_usd: '',
    precio_sugerido_usd: '',
    proveedor: 'Garden',
    afectar_cc: true,
    estado: 'En Stock',
    detalles: '',
    // Origen: comprado a un proveedor o recibido en parte de pago de un cliente
    origen_tipo: 'proveedor',
    cliente_origen_nombre: '',
    cliente_origen_telefono: ''
  };

  const [errorForm, setErrorForm] = useState('');
  const [cuentas, setCuentas] = useState([]);     // cuentas corrientes, para saber si el proveedor tiene una
  const [crearCC, setCrearCC] = useState(false);  // crear la cuenta del proveedor si no existe
  const [aviso, setAviso] = useState('');          // mensaje después de guardar

  const cargarCuentas = () =>
    fetch('/api/cuentas-corrientes').then(r => (r.ok ? r.json() : [])).then(d => setCuentas(Array.isArray(d) ? d : [])).catch(() => {});
  const cuentaDe = (nombre) => cuentas.find(c => String(c.nombre || '').trim().toLowerCase() === String(nombre || '').trim().toLowerCase());
  const esParteDePago = (d) => d && d.origen_tipo === 'parte_pago';

  const [formData, setFormData] = useState(initialForm);

  useEffect(() => {
    fetchDispositivos();
  }, []);

  const fetchDispositivos = async () => {
    try {
      setLoading(true);
      const resDisp = await fetch('/api/dispositivos').then(r => r.json());
      setDispositivos(resDisp || []);
    } catch (err) {
      console.error("Error al cargar dispositivos:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenCreate = () => {
    setEditingId(null);
    setFormData(initialForm);
    setErrorForm('');
    setCrearCC(false);
    cargarCuentas();
    setShowModal(true);
  };

  const handleOpenEdit = (d) => {
    setEditingId(d.id);
    setFormData({
      modelo: d.modelo || '',
      color: d.color || '',
      capacidad: d.capacidad || '128GB',
      bateria: d.bateria || 100,
      imei: d.imei || '',
      condicion: d.condicion || 'Usado Impecable',
      costo_usd: d.costo_usd !== undefined ? d.costo_usd : '',
      costo_reparacion_usd: d.costo_reparacion_usd !== undefined ? d.costo_reparacion_usd : '',
      precio_sugerido_usd: d.precio_sugerido_usd !== undefined ? d.precio_sugerido_usd : '',
      proveedor: esParteDePago(d) ? 'Garden' : (d.proveedor || 'Garden'),
      afectar_cc: false,
      estado: d.estado || 'En Stock',
      detalles: d.detalles || '',
      origen_tipo: esParteDePago(d) ? 'parte_pago' : 'proveedor',
      cliente_origen_nombre: d.cliente_origen_nombre || '',
      cliente_origen_telefono: d.cliente_origen_telefono || ''
    });
    setErrorForm('');
    setShowModal(true);
  };

  const handleDelete = async (id, modelo) => {
    if (!window.confirm(`¿Estás seguro de eliminar el equipo "${modelo}"?`)) return;
    try {
      const res = await fetch(`/api/dispositivos/${id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchDispositivos();
        if (onDataChange) onDataChange();
      }
    } catch (err) {
      console.error("Error al eliminar dispositivo:", err);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const parte = formData.origen_tipo === 'parte_pago';
    if (parte && (!formData.cliente_origen_nombre.trim() || !formData.cliente_origen_telefono.trim())) {
      setErrorForm('Completá nombre, apellido y celular del cliente que lo dejó en parte de pago.');
      return;
    }
    setErrorForm('');
    try {
      const url = editingId ? `/api/dispositivos/${editingId}` : '/api/dispositivos';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          proveedor: parte ? 'Parte de pago' : formData.proveedor,
          afectar_cc: parte ? false : formData.afectar_cc,
          crear_cc: !parte && formData.afectar_cc && crearCC,
          cotizacion: dolarCotiz,
          costo_usd: parseFloat(formData.costo_usd) || 0,
          costo_reparacion_usd: parseFloat(formData.costo_reparacion_usd) || 0,
          precio_sugerido_usd: parseFloat(formData.precio_sugerido_usd) || 0,
          precio_sugerido_pesos: (parseFloat(formData.precio_sugerido_usd) || 0) * dolarCotiz
        })
      });

      if (res.ok) {
        const data = await res.clone().json().catch(() => ({}));
        const cc = data && data.cuentaCorriente;
        if (cc && cc.error) {
          setAviso('El equipo se guardó, pero no se pudo sumar el costo a la cuenta corriente. Cargalo a mano en Cuentas Corrientes.');
        } else if (cc && cc.entidad) {
          const m = (n) => `${cc.moneda === 'ARS' ? '$' : 'US$'} ${Number(n).toLocaleString('es-AR')}`;
          setAviso(`${cc.creada ? `Se creó la cuenta corriente de ${cc.entidad}. ` : ''}Se sumaron ${m(cc.monto)} a la cuenta de ${cc.entidad}: ahora le debemos ${m(cc.saldo)}.`);
        }
        setShowModal(false);
        setEditingId(null);
        setFormData(initialForm);
        fetchDispositivos();
        if (onDataChange) onDataChange();
      }
    } catch (err) {
      console.error("Error al guardar dispositivo:", err);
    }
  };

  const filtered = dispositivos.filter(d => {
    const matchesSearch = 
      d.modelo.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (d.imei && d.imei.includes(searchTerm)) ||
      (d.color && d.color.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (d.proveedor && d.proveedor.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (d.cliente_origen_nombre && d.cliente_origen_nombre.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (d.cliente_origen_telefono && d.cliente_origen_telefono.includes(searchTerm));
    
    if (filterEstado === 'ALL') return matchesSearch && d.estado !== 'Vendido';
    return matchesSearch && d.estado === filterEstado;
  });

  const handleDragStart = (e, index) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', String(index)); } catch (err) {}
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragIndex !== index) setOverIndex(index);
  };

  const handleDrop = (e, index) => {
    e.preventDefault();
    if (dragIndex === null || dragIndex === index) {
      setDragIndex(null);
      setOverIndex(null);
      return;
    }
    const reorder = (listaFiltrada, from, to) => {
      const ids = listaFiltrada.map(d => d.id);
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved);
      const idToRank = {};
      ids.forEach((id, idx) => { idToRank[id] = idx; });
      return dispositivos.slice().sort((a, b) => (idToRank[a.id] ?? 0) - (idToRank[b.id] ?? 0));
    };
    setDispositivos(reorder(filtered, dragIndex, index));
    setDragIndex(null);
    setOverIndex(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between bg-slate-900/90 p-6 rounded-2xl border border-slate-800 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Smartphone className="w-6 h-6 text-indigo-400" />
            Stock de Celulares y Equipos
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            Gestión individual de iPhones, Samsungs y dispositivos por IMEI, batería, costo, precios y proveedor.
          </p>
        </div>
        <button
          onClick={handleOpenCreate}
          className="bg-indigo-600 hover:bg-indigo-500 text-white font-medium px-4 py-2.5 rounded-xl shadow-lg shadow-indigo-600/30 transition-all flex items-center gap-2 text-sm justify-center"
        >
          <Plus className="w-4 h-4" />
          Ingresar Celular
        </button>
      </div>

      {/* Filtros y Búsqueda */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Buscar por modelo, IMEI, color, proveedor..."
            className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto w-full sm:w-auto">
          {['ALL', 'En Stock', 'Señado', 'En Taller', 'Vendido'].map(st => (
            <button
              key={st}
              onClick={() => setFilterEstado(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                filterEstado === st 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {st === 'ALL' ? 'Disponibles' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Grid de Dispositivos */}
      {loading ? (
        <div className="text-center py-12 text-slate-500">Cargando inventario de equipos...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-500 bg-slate-900/60 rounded-2xl border border-slate-800 text-sm">
          No se encontraron dispositivos con ese criterio.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((d, index) => {
            const estadoColors = {
              'En Stock': 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
              'Señado': 'bg-fuchsia-500/10 text-fuchsia-400 border-fuchsia-500/20',
              'En Taller': 'bg-amber-500/10 text-amber-400 border-amber-500/20',
              'Vendido': 'bg-slate-800 text-slate-400 border-slate-700'
            };

            return (
              <div
                key={d.id}
                draggable
                onDragStart={e => handleDragStart(e, index)}
                onDragOver={e => handleDragOver(e, index)}
                onDrop={e => handleDrop(e, index)}
                onDragEnd={() => { setDragIndex(null); setOverIndex(null); }}
                className={`bg-slate-900/90 border p-5 rounded-2xl transition space-y-4 flex flex-col justify-between shadow-lg cursor-grab active:cursor-grabbing select-none ${
                  dragIndex === index
                    ? 'border-indigo-500 opacity-50'
                    : overIndex === index
                      ? 'border-indigo-400 ring-2 ring-indigo-500/40'
                      : 'border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="w-full flex items-center justify-between">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Stock</span>
                  <span className="text-slate-600 text-lg leading-none">⠿</span>
                </div>
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-white text-base leading-snug">{d.modelo}</h3>
                      <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                        <span>{d.capacidad}</span>
                        <span>•</span>
                        <span>{d.color}</span>
                        <span>•</span>
                        <span className="text-indigo-400 font-medium">{d.condicion}</span>
                      </div>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${estadoColors[d.estado] || estadoColors['En Stock']}`}>
                      {d.estado}
                    </span>
                  </div>

                  {/* IMEI & Batería */}
                  <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-slate-800/80 text-xs">
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <Battery className="w-4 h-4 text-emerald-400" />
                      <span>Batería: <strong className="text-white">{d.bateria ? `${d.bateria}%` : 'N/A'}</strong></span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-400 justify-end">
                      <Tag className="w-3.5 h-3.5 text-slate-500" />
                      <span className="font-mono text-[11px] text-slate-300">
                        {d.imei ? `IMEI: ${d.imei.slice(-6)}` : 'Sin IMEI'}
                      </span>
                    </div>
                  </div>

                  {d.detalles && (
                    <div className="mt-2 text-xs text-slate-400 bg-slate-800/50 p-2 rounded-lg border border-slate-800">
                      {d.detalles}
                    </div>
                  )}
                </div>

                {/* Precios, Proveedor y Acciones */}
                <div>
                  <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase">Costo Base</div>
                      <div className="text-sm font-bold text-slate-300 font-mono">${d.costo_usd} USD</div>
                      {d.costo_reparacion_usd > 0 && (
                        <div className="text-[10px] text-amber-400 font-mono">+${d.costo_reparacion_usd} rep</div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] text-slate-500 uppercase">PVP Sugerido</div>
                      <div className="text-base font-bold text-emerald-400 font-mono">
                        ${d.precio_sugerido_usd} USD
                      </div>
                      <div className="text-[10px] text-slate-400">
                        ~${(d.precio_sugerido_usd * dolarCotiz).toLocaleString('es-AR', { maximumFractionDigits: 0 })} ARS
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-800/60 flex items-center justify-between">
                    {esParteDePago(d) ? (
                      <span className="text-[11px] text-slate-400 min-w-0">
                        <span className="text-amber-400 font-semibold">Parte de pago:</span>{' '}
                        <strong className="text-slate-300">{d.cliente_origen_nombre || 'Cliente'}</strong>
                        {d.cliente_origen_telefono && (
                          telefonoWhatsApp(d.cliente_origen_telefono) ? (
                            <a href={`https://wa.me/${telefonoWhatsApp(d.cliente_origen_telefono)}`} target="_blank" rel="noreferrer"
                              className="ml-1 inline-flex items-center gap-0.5 text-emerald-400 hover:underline" title="Escribirle por WhatsApp">
                              <MessageCircle className="w-3 h-3" />{d.cliente_origen_telefono}
                            </a>
                          ) : <span className="ml-1">{d.cliente_origen_telefono}</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">Prov: <strong className="text-slate-300">{d.proveedor || 'Sin Prov.'}</strong></span>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleOpenEdit(d)}
                        className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 px-2.5 py-1 rounded-lg transition"
                        title="Editar Stock / Precio"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        Editar
                      </button>
                      <button
                        onClick={() => handleDelete(d.id, d.modelo)}
                        className="flex items-center gap-1 text-xs text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 rounded-lg transition"
                        title="Eliminar de inventario"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Borrar
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {aviso && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md bg-emerald-600 text-white text-sm rounded-xl shadow-2xl px-4 py-3 flex items-start gap-3">
          <span className="flex-1">{aviso}</span>
          <button onClick={() => setAviso('')} className="text-white/80 hover:text-white"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Modal Alta / Edición Dispositivo */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-indigo-400" />
                {editingId ? 'Editar Celular / Precios' : 'Ingresar Equipo al Inventario'}
              </h2>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-white text-lg font-bold">✕</button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Modelo de Dispositivo *</label>
                <input
                  type="text"
                  required
                  value={formData.modelo}
                  onChange={e => setFormData({ ...formData, modelo: e.target.value })}
                  placeholder="ej. iPhone 15 Pro Max / Samsung S25 Ultra"
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Capacidad</label>
                  <select
                    value={formData.capacidad}
                    onChange={e => setFormData({ ...formData, capacidad: e.target.value })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                  >
                    <option value="64GB">64GB</option>
                    <option value="128GB">128GB</option>
                    <option value="256GB">256GB</option>
                    <option value="512GB">512GB</option>
                    <option value="1TB">1TB</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Color</label>
                  <input
                    type="text"
                    value={formData.color}
                    onChange={e => setFormData({ ...formData, color: e.target.value })}
                    placeholder="ej. Black / Natural"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Batería %</label>
                  <input
                    type="number"
                    value={formData.bateria}
                    onChange={e => setFormData({ ...formData, bateria: e.target.value })}
                    placeholder="ej. 89"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">IMEI / N° Serie</label>
                  <input
                    type="text"
                    value={formData.imei}
                    onChange={e => setFormData({ ...formData, imei: e.target.value })}
                    placeholder="ej. 354155..."
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Condición</label>
                  <select
                    value={formData.condicion}
                    onChange={e => setFormData({ ...formData, condicion: e.target.value })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                  >
                    <option value="Nuevo Sellado">Nuevo Sellado</option>
                    <option value="Open Box">Open Box</option>
                    <option value="Usado Impecable">Usado Impecable</option>
                    <option value="Usado (Detalles)">Usado (Detalles)</option>
                    <option value="Para Reparar">Para Reparar</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 bg-slate-800/40 p-3.5 rounded-xl border border-slate-800">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{formData.origen_tipo === 'parte_pago' ? 'Valor tomado (USD) *' : 'Costo Compra (USD) *'}</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={formData.costo_usd}
                    onChange={e => setFormData({ ...formData, costo_usd: e.target.value })}
                    placeholder="ej. 500"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-sm text-white font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Costo Rep. (USD)</label>
                  <input
                    type="number"
                    step="any"
                    value={formData.costo_reparacion_usd}
                    onChange={e => setFormData({ ...formData, costo_reparacion_usd: e.target.value })}
                    placeholder="0"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-sm text-white font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">PVP Sugerido (USD)</label>
                  <input
                    type="number"
                    step="any"
                    value={formData.precio_sugerido_usd}
                    onChange={e => setFormData({ ...formData, precio_sugerido_usd: e.target.value })}
                    placeholder="ej. 650"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-sm text-white font-mono font-bold text-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">¿De dónde viene el equipo?</label>
                <div className="grid grid-cols-2 rounded-xl border border-slate-700 overflow-hidden text-xs sm:text-sm font-semibold">
                  {[['proveedor', 'Compra a proveedor'], ['parte_pago', 'Parte de pago (cliente)']].map(([id, l]) => (
                    <button key={id} type="button" onClick={() => setFormData({ ...formData, origen_tipo: id })}
                      className={`px-3 py-2 ${formData.origen_tipo === id ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-slate-200'}`}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>

              {formData.origen_tipo === 'parte_pago' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-amber-500/5 border border-amber-500/20 p-3.5 rounded-xl">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Nombre y apellido del cliente *</label>
                    <input
                      value={formData.cliente_origen_nombre}
                      onChange={e => setFormData({ ...formData, cliente_origen_nombre: e.target.value })}
                      placeholder="ej. Juan Pérez"
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Celular del cliente *</label>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={formData.cliente_origen_telefono}
                      onChange={e => setFormData({ ...formData, cliente_origen_telefono: e.target.value })}
                      placeholder="ej. 223 512-3456"
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {formData.origen_tipo !== 'parte_pago' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Proveedor</label>
                  {origenes.includes(formData.proveedor) ? (
                    <select
                      value={formData.proveedor}
                      onChange={e => {
                        const v = e.target.value;
                        setFormData({ ...formData, proveedor: v === '__manual__' ? '' : v });
                      }}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                    >
                      {origenes.map(p => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                      <option value="__manual__">✏️ Escribir otro...</option>
                    </select>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        value={formData.proveedor}
                        onChange={e => setFormData({ ...formData, proveedor: e.target.value })}
                        placeholder="Escribir proveedor / origen..."
                        className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                      />
                      <button
                        type="button"
                        onClick={guardarProveedorExtra}
                        title="Guardar este proveedor para futuras cargas"
                        className="shrink-0 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs text-white font-medium transition-colors"
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, proveedor: 'Garden' })}
                        className="shrink-0 px-2.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-xs text-slate-200 transition-colors"
                      >
                        Volver
                      </button>
                    </div>
                  )}
                  {proveedoresExtra.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {proveedoresExtra.map(p => (
                        <span key={p} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800/60 border border-slate-700 text-[11px] text-slate-300">
                          {p}
                          <button
                            type="button"
                            onClick={() => eliminarProveedorExtra(p)}
                            title={`Eliminar "${p}"`}
                            className="text-slate-500 hover:text-rose-400 transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Estado</label>
                  <select
                    value={formData.estado}
                    onChange={e => setFormData({ ...formData, estado: e.target.value })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
                  >
                    <option value="En Stock">En Stock</option>
                    <option value="Señado">Señado</option>
                    <option value="En Taller">En Taller</option>
                    <option value="Vendido">Vendido</option>
                  </select>
                </div>
              </div>

              {!editingId && formData.origen_tipo !== 'parte_pago' && formData.proveedor.trim() && formData.proveedor.trim().toLowerCase() !== 'stock' && (() => {
                const cta = cuentaDe(formData.proveedor);
                const costo = parseFloat(formData.costo_usd) || 0;
                return (
                  <div className="p-2.5 bg-slate-800/40 rounded-xl space-y-1.5">
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        id="afectar_cc"
                        checked={formData.afectar_cc && (!!cta || crearCC)}
                        onChange={e => {
                          setFormData({ ...formData, afectar_cc: e.target.checked });
                          if (!cta) setCrearCC(e.target.checked);
                        }}
                        className="mt-0.5 rounded bg-slate-700 text-indigo-600 focus:ring-0"
                      />
                      <label htmlFor="afectar_cc" className="text-xs text-slate-300">
                        {cta ? (
                          <>Sumar {costo ? <strong>US$ {costo.toLocaleString('es-AR')}</strong> : 'el costo'} a la <strong>cuenta corriente de {cta.nombre}</strong>
                            <span className="text-slate-500"> (hoy le debemos US$ {(parseFloat(cta.saldo_adeudado) || 0).toLocaleString('es-AR')})</span></>
                        ) : (
                          <><strong>{formData.proveedor.trim()}</strong> no tiene cuenta corriente. Marcá para <strong>crearla y sumarle el costo</strong>.</>
                        )}
                      </label>
                    </div>
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Notas / Detalles Técnicos</label>
                <textarea
                  rows="2"
                  value={formData.detalles}
                  onChange={e => setFormData({ ...formData, detalles: e.target.value })}
                  placeholder="ej. Tapa trasera cambiada con láser, pantalla 100% original..."
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                ></textarea>
              </div>

              {errorForm && <div className="text-sm text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">{errorForm}</div>}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-400 text-sm">Cancelar</button>
                <button type="submit" className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-5 py-2 rounded-xl text-sm shadow-lg shadow-indigo-600/30">
                  {editingId ? 'Guardar Cambios' : 'Guardar en Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
