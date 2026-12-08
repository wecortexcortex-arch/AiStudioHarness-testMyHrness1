import { Plus, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { filterMemoryEntries } from '../lib/agentUtils';
import type { MemoryEntry } from '../types';

interface MemoryViewProps {
  memories: MemoryEntry[];
  onSaveMemory: (payload: {
    id?: string;
    key: string;
    category: string;
    content: string;
    tags: string[];
  }) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

export function MemoryView({ memories, onSaveMemory, onDeleteMemory }: MemoryViewProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('todas');
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [keyInput, setKeyInput] = useState('');
  const [categoryInput, setCategoryInput] = useState('proyecto');
  const [tagsInput, setTagsInput] = useState('');
  const [contentInput, setContentInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>(['todas']);
    for (const m of memories) {
      if (m.category) set.add(m.category);
    }
    return Array.from(set);
  }, [memories]);

  const filtered = useMemo(
    () => filterMemoryEntries(memories, query, categoryFilter),
    [memories, query, categoryFilter]
  );

  const resetForm = () => {
    setEditingId(undefined);
    setKeyInput('');
    setCategoryInput('proyecto');
    setTagsInput('');
    setContentInput('');
    setFormError(null);
  };

  const handleEdit = (entry: MemoryEntry) => {
    setEditingId(entry.id);
    setKeyInput(entry.key);
    setCategoryInput(entry.category);
    setTagsInput(entry.tags.join(', '));
    setContentInput(entry.content);
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim() || !contentInput.trim()) {
      setFormError('Debes indicar una clave y un contenido.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveMemory({
        id: editingId,
        key: keyInput.trim(),
        category: categoryInput.trim() || 'general',
        content: contentInput.trim(),
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      resetForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row h-full min-h-0 bg-slate-50 overflow-hidden">
      {/* Left: Memory Records List */}
      <div className="flex-1 flex flex-col min-w-0 border-b lg:border-b-0 lg:border-r border-slate-200">
        <div className="px-6 py-4 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold text-slate-900">Memoria persistente</h1>
            <p className="text-xs text-slate-500 tabular-nums">
              {memories.length} registros almacenados accesibles por el agente en cada sesión
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <label htmlFor="memory-search" className="sr-only">
                Buscar en memoria
              </label>
              <input
                id="memory-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar clave o contenido..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus:bg-white"
              />
            </div>

            <label htmlFor="memory-category-filter" className="sr-only">
              Filtrar por categoría
            </label>
            <select
              id="memory-category-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="text-xs bg-white border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'todas' ? 'Todas las categorías' : cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {filtered.length === 0 ? (
            <div className="p-8 text-center bg-white border border-slate-200 rounded-lg">
              <p className="text-sm font-medium text-slate-900 mb-1">
                No hay registros de memoria que coincidan
              </p>
              <p className="text-xs text-slate-500">
                Crea una entrada en el panel lateral o pídele al agente que guarde información desde la conversación.
              </p>
            </div>
          ) : (
            filtered.map((entry) => (
              <div
                key={entry.id}
                className="p-4 bg-white border border-slate-200 rounded-lg space-y-2"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="text-sm font-mono font-semibold text-slate-900 truncate">
                      {entry.key}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                      <span>{entry.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>origen: {entry.source}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {new Date(entry.updatedAt).toLocaleString('es-ES')}
                      </span>
                      {entry.tags.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{entry.tags.join(', ')}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEdit(entry)}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMemory(entry.id)}
                      aria-label={`Eliminar memoria '${entry.key}'`}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <p className="text-sm text-slate-700 whitespace-pre-wrap break-words leading-relaxed">
                  {entry.content}
                </p>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right: Create/Edit Form */}
      <div className="w-full lg:w-96 shrink-0 bg-white p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-slate-900">
            {editingId ? 'Editar memoria' : 'Agregar registro a memoria'}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Cancelar
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="mem-key" className="block text-xs font-medium text-slate-700 mb-1">
              Clave identificadora
            </label>
            <input
              id="mem-key"
              type="text"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="ej. preferencias_usuario"
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label htmlFor="mem-category" className="block text-xs font-medium text-slate-700 mb-1">
              Categoría
            </label>
            <input
              id="mem-category"
              type="text"
              value={categoryInput}
              onChange={(e) => setCategoryInput(e.target.value)}
              placeholder="proyecto, sistema, contexto..."
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label htmlFor="mem-tags" className="block text-xs font-medium text-slate-700 mb-1">
              Etiquetas (separadas por coma)
            </label>
            <input
              id="mem-tags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="drive, blender, notas"
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label htmlFor="mem-content" className="block text-xs font-medium text-slate-700 mb-1">
              Contenido
            </label>
            <textarea
              id="mem-content"
              rows={6}
              value={contentInput}
              onChange={(e) => setContentInput(e.target.value)}
              placeholder="Información persistente que el agente podrá consultar..."
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus:bg-white"
            />
          </div>

          {formError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
              {formError}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{saving ? 'Guardando...' : editingId ? 'Actualizar memoria' : 'Guardar en memoria'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
